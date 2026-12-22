use crate::{
    ignore_rules::{is_context_ignored_dir, IgnoreStack},
    workspace::strip_verbatim_prefix,
};
use notify::{
    event::{CreateKind, ModifyKind, RemoveKind},
    Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher,
};
use serde::Serialize;
use std::{
    collections::{HashMap, HashSet},
    path::{Component, Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc::{self, RecvTimeoutError, Sender},
        Arc, Mutex,
    },
    thread::{self, JoinHandle},
    time::{Duration, Instant},
};
use tauri::{Emitter, State, Window};

const DEBOUNCE_DELAY: Duration = Duration::from_millis(180);
const MAX_BURST_DELAY: Duration = Duration::from_millis(800);
const MAX_REPORTED_PATHS: usize = 512;
const MAX_IGNORE_CACHE_ENTRIES: usize = 2048;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct WorkspaceChangeEvent {
    pub root: String,
    pub paths: Vec<String>,
}

enum WatchSignal {
    Paths(Vec<PathBuf>),
    InvalidateAndPaths(Vec<PathBuf>),
    Rescan,
    Stop,
}

struct ActiveWatch {
    root: PathBuf,
    root_label: String,
    watcher: Option<RecommendedWatcher>,
    stop_flag: Arc<AtomicBool>,
    signal_tx: Sender<WatchSignal>,
    worker: Option<JoinHandle<()>>,
}

impl Drop for ActiveWatch {
    fn drop(&mut self) {
        self.stop_flag.store(true, Ordering::SeqCst);
        let _ = self.watcher.take();
        let _ = self.signal_tx.send(WatchSignal::Stop);
        if let Some(handle) = self.worker.take() {
            let _ = handle.join();
        }
    }
}

#[derive(Default)]
struct WatcherState {
    active: HashMap<String, ActiveWatch>,
    generations: HashMap<String, u64>,
}

#[derive(Default)]
pub struct WorkspaceWatcher(Arc<Mutex<WatcherState>>);

impl WorkspaceWatcher {
    pub fn unwatch_label(&self, label: &str) {
        let removed = if let Ok(mut state) = self.0.lock() {
            let next_gen = state.generations.get(label).copied().unwrap_or(0).wrapping_add(1);
            state.generations.insert(label.to_string(), next_gen);
            state.active.remove(label)
        } else {
            None
        };
        drop(removed);
    }
}

pub fn is_temp_atomic_file(path: &Path) -> bool {
    let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
        return false;
    };
    name.starts_with(".folio-") && name.ends_with(".tmp")
}

fn try_relative_watch_parts(root: &Path, path: &Path) -> Option<Vec<String>> {
    let norm_root = strip_verbatim_prefix(root);
    let norm_path = strip_verbatim_prefix(path);
    if let Ok(rel) = norm_path.strip_prefix(&norm_root) {
        return Some(
            rel.components()
                .filter_map(|component| match component {
                    Component::Normal(part) => Some(part.to_string_lossy().into_owned()),
                    _ => None,
                })
                .collect(),
        );
    }

    // Case-insensitive fallback on Windows when drive letter or folder casing differs.
    // Compare per Path component so case-length-changing Unicode (e.g. 'İ', 'K') never
    // causes invalid UTF-8 byte-index slicing.
    if cfg!(windows) {
        let root_parts: Vec<String> = norm_root
            .components()
            .map(|c| c.as_os_str().to_string_lossy().to_lowercase())
            .collect();
        let path_components: Vec<Component<'_>> = norm_path.components().collect();
        if path_components.len() >= root_parts.len()
            && path_components
                .iter()
                .zip(root_parts.iter())
                .all(|(comp, root_part)| {
                    comp.as_os_str().to_string_lossy().to_lowercase() == *root_part
                })
        {
            return Some(
                path_components[root_parts.len()..]
                    .iter()
                    .filter_map(|component| match component {
                        Component::Normal(part) => Some(part.to_string_lossy().into_owned()),
                        _ => None,
                    })
                    .collect(),
            );
        }
    }

    None
}

fn relative_watch_parts(root: &Path, path: &Path) -> Vec<String> {
    if let Some(parts) = try_relative_watch_parts(root, path) {
        return parts;
    }
    let norm_path = strip_verbatim_prefix(path);
    norm_path
        .components()
        .filter_map(|component| match component {
            Component::Normal(part) => Some(part.to_string_lossy().into_owned()),
            _ => None,
        })
        .collect()
}

fn should_ignore_watch_path_cached(
    root: &Path,
    path: &Path,
    ignore_cache: Option<&mut HashMap<PathBuf, IgnoreStack>>,
) -> bool {
    if is_temp_atomic_file(path) {
        return true;
    }
    let norm_root = strip_verbatim_prefix(root);
    let parts = relative_watch_parts(&norm_root, path);
    if parts.is_empty() {
        return false;
    }

    // Fast-path: check universally/context ignored directories (`.git`, `node_modules`, `target`, ...)
    // BEFORE reading any `.gitignore` files from disk or compiling glob regexes.
    let mut fast_dir = norm_root.clone();
    for (idx, part) in parts.iter().enumerate() {
        let next_path = fast_dir.join(part);
        let is_last = idx + 1 == parts.len();
        let is_dir = if is_last { next_path.is_dir() } else { true };
        if is_dir && is_context_ignored_dir(&fast_dir, part) {
            return true;
        }
        fast_dir = next_path;
    }

    let is_gitignore_file = parts
        .last()
        .is_some_and(|name| name.eq_ignore_ascii_case(".gitignore"));

    let mut current_dir = norm_root.clone();
    let mut cache_opt = ignore_cache;
    let mut stack = match cache_opt.as_deref_mut() {
        Some(cache) => cache
            .entry(norm_root.clone())
            .or_insert_with(|| IgnoreStack::for_root(&norm_root))
            .clone(),
        None => IgnoreStack::for_root(&norm_root),
    };

    for (idx, part) in parts.iter().enumerate() {
        let next_path = current_dir.join(part);
        let is_last = idx + 1 == parts.len();
        let is_dir = if is_last { next_path.is_dir() } else { true };

        if is_last && is_gitignore_file && !is_dir {
            return false;
        }
        if stack.is_gitignored(&next_path, is_dir) {
            return true;
        }
        if !is_last {
            stack = match cache_opt.as_deref_mut() {
                Some(cache) => {
                    if cache.len() >= MAX_IGNORE_CACHE_ENTRIES && !cache.contains_key(&next_path) {
                        cache.clear();
                    }
                    cache
                        .entry(next_path.clone())
                        .or_insert_with(|| stack.enter_dir(&next_path))
                        .clone()
                }
                None => stack.enter_dir(&next_path),
            };
            current_dir = next_path;
        }
    }
    false
}

#[cfg(test)]
pub fn should_ignore_watch_path(root: &Path, path: &Path) -> bool {
    should_ignore_watch_path_cached(root, path, None)
}

pub fn is_relevant_event_kind(kind: &EventKind) -> bool {
    !matches!(kind, EventKind::Access(_))
}

fn filter_watch_paths_rebased_cached(
    canonical_root: &Path,
    logical_root: &Path,
    paths: &[PathBuf],
    mut ignore_cache: Option<&mut HashMap<PathBuf, IgnoreStack>>,
) -> Vec<String> {
    let norm_canon_root = strip_verbatim_prefix(canonical_root);
    let norm_logical_root = strip_verbatim_prefix(logical_root);
    let needs_rebase = norm_canon_root != norm_logical_root;
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for path in paths {
        if should_ignore_watch_path_cached(canonical_root, path, ignore_cache.as_deref_mut()) {
            continue;
        }
        let resolved = if needs_rebase {
            if let Some(rel_parts) = try_relative_watch_parts(&norm_canon_root, path) {
                let mut rebased = norm_logical_root.clone();
                for part in rel_parts {
                    rebased.push(part);
                }
                rebased
            } else {
                strip_verbatim_prefix(path)
            }
        } else {
            strip_verbatim_prefix(path)
        };
        let text = resolved.to_string_lossy().into_owned();
        if seen.insert(text.to_lowercase()) {
            out.push(text);
        }
    }
    out
}

#[cfg(test)]
pub fn filter_watch_paths_rebased(
    canonical_root: &Path,
    logical_root: &Path,
    paths: &[PathBuf],
) -> Vec<String> {
    filter_watch_paths_rebased_cached(canonical_root, logical_root, paths, None)
}

#[cfg(test)]
pub fn filter_watch_paths(root: &Path, paths: &[PathBuf]) -> Vec<String> {
    filter_watch_paths_rebased(root, root, paths)
}

fn spawn_debounce_worker_with_delays<F>(
    root: PathBuf,
    root_label: String,
    stop_flag: Arc<AtomicBool>,
    rx: mpsc::Receiver<WatchSignal>,
    debounce_delay: Duration,
    max_burst_delay: Duration,
    mut on_emit: F,
) -> JoinHandle<()>
where
    F: FnMut(WorkspaceChangeEvent) + Send + 'static,
{
    thread::spawn(move || {
        let mut pending = HashSet::<String>::new();
        let mut overflowed = false;
        let mut burst_started: Option<Instant> = None;
        let mut last_relevant: Option<Instant> = None;
        let mut ignore_cache = HashMap::<PathBuf, IgnoreStack>::new();

        let flush = |pending: &mut HashSet<String>,
                     overflowed: &mut bool,
                     burst_started: &mut Option<Instant>,
                     last_relevant: &mut Option<Instant>,
                     on_emit: &mut F| {
            let payload = WorkspaceChangeEvent {
                root: root_label.clone(),
                paths: if *overflowed {
                    Vec::new()
                } else {
                    pending.drain().collect()
                },
            };
            *overflowed = false;
            *burst_started = None;
            *last_relevant = None;
            on_emit(payload);
        };

        loop {
            if stop_flag.load(Ordering::SeqCst) {
                break;
            }
            let timeout = match (burst_started, last_relevant) {
                (Some(started), Some(last)) => {
                    let remaining_burst = max_burst_delay.saturating_sub(started.elapsed());
                    let remaining_debounce = debounce_delay.saturating_sub(last.elapsed());
                    Some(remaining_debounce.min(remaining_burst))
                }
                (Some(started), None) => {
                    let remaining_burst = max_burst_delay.saturating_sub(started.elapsed());
                    Some(debounce_delay.min(remaining_burst))
                }
                _ => None,
            };

            let signal = match timeout {
                Some(wait) => match rx.recv_timeout(wait) {
                    Ok(sig) => Some(sig),
                    Err(RecvTimeoutError::Timeout) => None,
                    Err(RecvTimeoutError::Disconnected) => break,
                },
                None => match rx.recv() {
                    Ok(sig) => Some(sig),
                    Err(_) => break,
                },
            };

            if stop_flag.load(Ordering::SeqCst) {
                break;
            }

            match signal {
                Some(WatchSignal::Stop) => break,
                Some(WatchSignal::Rescan) => {
                    ignore_cache.clear();
                    let now = Instant::now();
                    if burst_started.is_none() {
                        burst_started = Some(now);
                    }
                    last_relevant = Some(now);
                    overflowed = true;
                    pending.clear();
                    if let Some(started) = burst_started {
                        let burst_expired = started.elapsed() >= max_burst_delay;
                        let debounce_expired =
                            last_relevant.is_some_and(|last| last.elapsed() >= debounce_delay);
                        if burst_expired || debounce_expired {
                            flush(
                                &mut pending,
                                &mut overflowed,
                                &mut burst_started,
                                &mut last_relevant,
                                &mut on_emit,
                            );
                        }
                    }
                }
                Some(sig @ (WatchSignal::Paths(_) | WatchSignal::InvalidateAndPaths(_))) => {
                    let (paths, force_invalidate) = match sig {
                        WatchSignal::Paths(p) => (p, false),
                        WatchSignal::InvalidateAndPaths(p) => (p, true),
                        _ => unreachable!(),
                    };
                    if force_invalidate
                        || ignore_cache.len() > MAX_IGNORE_CACHE_ENTRIES
                        || paths.iter().any(|p| {
                            p.is_dir()
                                || p.file_name()
                                    .and_then(|n| n.to_str())
                                    .is_some_and(|n| n.eq_ignore_ascii_case(".gitignore"))
                        })
                    {
                        ignore_cache.clear();
                    }
                    let filtered = filter_watch_paths_rebased_cached(
                        &root,
                        Path::new(&root_label),
                        &paths,
                        Some(&mut ignore_cache),
                    );
                    if !filtered.is_empty() {
                        let now = Instant::now();
                        if burst_started.is_none() {
                            burst_started = Some(now);
                        }
                        last_relevant = Some(now);
                        if !overflowed {
                            for item in filtered {
                                if pending.len() >= MAX_REPORTED_PATHS {
                                    overflowed = true;
                                    pending.clear();
                                    break;
                                }
                                pending.insert(item);
                            }
                        }
                    }
                    if let Some(started) = burst_started {
                        let burst_expired = started.elapsed() >= max_burst_delay;
                        let debounce_expired =
                            last_relevant.is_some_and(|last| last.elapsed() >= debounce_delay);
                        if burst_expired || debounce_expired {
                            flush(
                                &mut pending,
                                &mut overflowed,
                                &mut burst_started,
                                &mut last_relevant,
                                &mut on_emit,
                            );
                        }
                    }
                }
                None => {
                    if burst_started.is_some() {
                        flush(
                            &mut pending,
                            &mut overflowed,
                            &mut burst_started,
                            &mut last_relevant,
                            &mut on_emit,
                        );
                    }
                }
            }
        }
    })
}

fn spawn_debounce_worker<F>(
    root: PathBuf,
    root_label: String,
    stop_flag: Arc<AtomicBool>,
    rx: mpsc::Receiver<WatchSignal>,
    on_emit: F,
) -> JoinHandle<()>
where
    F: FnMut(WorkspaceChangeEvent) + Send + 'static,
{
    spawn_debounce_worker_with_delays(
        root,
        root_label,
        stop_flag,
        rx,
        DEBOUNCE_DELAY,
        MAX_BURST_DELAY,
        on_emit,
    )
}

#[tauri::command]
pub async fn watch_workspace(
    window: Window,
    state: State<'_, WorkspaceWatcher>,
    root: String,
) -> Result<(), String> {
    let shared = Arc::clone(&state.0);
    tauri::async_runtime::spawn_blocking(move || {
        let root_path = PathBuf::from(&root);
        if !root_path.is_dir() {
            return Err("Workspace folder does not exist or is not a directory.".into());
        }
        let canonical = root_path
            .canonicalize()
            .unwrap_or_else(|_| root_path.clone());
        let label = window.label().to_string();

        let (my_gen, previous) = if let Ok(mut guard) = shared.lock() {
            if guard
                .active
                .get(&label)
                .is_some_and(|active| active.root == canonical && active.root_label == root)
            {
                return Ok(());
            }
            let next_gen = guard
                .generations
                .get(&label)
                .copied()
                .unwrap_or(0)
                .wrapping_add(1);
            guard.generations.insert(label.clone(), next_gen);
            (next_gen, guard.active.remove(&label))
        } else {
            return Err("Watcher state lock poisoned.".into());
        };
        drop(previous);

        let (signal_tx, signal_rx) = mpsc::channel::<WatchSignal>();
        let stop_flag = Arc::new(AtomicBool::new(false));
        let tx_for_cb = signal_tx.clone();
        let stop_for_cb = stop_flag.clone();
        let mut watcher =
            notify::recommended_watcher(move |result: notify::Result<Event>| {
                if stop_for_cb.load(Ordering::SeqCst) {
                    return;
                }
                match result {
                    Ok(event) if event.need_rescan() => {
                        let _ = tx_for_cb.send(WatchSignal::Rescan);
                    }
                    Ok(event) if is_relevant_event_kind(&event.kind) && !event.paths.is_empty() => {
                        let invalidates_tree = matches!(
                            event.kind,
                            EventKind::Modify(ModifyKind::Name(_))
                                | EventKind::Create(CreateKind::Folder)
                                | EventKind::Remove(RemoveKind::Folder)
                        );
                        if invalidates_tree {
                            let _ = tx_for_cb.send(WatchSignal::InvalidateAndPaths(event.paths));
                        } else {
                            let _ = tx_for_cb.send(WatchSignal::Paths(event.paths));
                        }
                    }
                    Err(_) => {
                        let _ = tx_for_cb.send(WatchSignal::Rescan);
                    }
                    _ => {}
                }
            })
            .map_err(|error| error.to_string())?;

        watcher
            .watch(&canonical, RecursiveMode::Recursive)
            .map_err(|error| error.to_string())?;

        let emit_window = window.clone();
        let emit_label = label.clone();
        let worker = spawn_debounce_worker(
            canonical.clone(),
            root.clone(),
            stop_flag.clone(),
            signal_rx,
            move |payload| {
                let _ = emit_window.emit_to(&emit_label, "workspace-changed", payload);
            },
        );

        let candidate = ActiveWatch {
            root: canonical,
            root_label: root,
            watcher: Some(watcher),
            stop_flag,
            signal_tx,
            worker: Some(worker),
        };

        let to_drop = if let Ok(mut guard) = shared.lock() {
            if guard.generations.get(&label).copied() == Some(my_gen) {
                guard.active.insert(label, candidate)
            } else {
                // A newer watch_workspace or unwatch_workspace superseded this call while setting up.
                Some(candidate)
            }
        } else {
            Some(candidate)
        };
        drop(to_drop);
        Ok(())
    })
    .await
    .map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn unwatch_workspace(
    window: Window,
    state: State<'_, WorkspaceWatcher>,
) -> Result<(), String> {
    let shared = Arc::clone(&state.0);
    let label = window.label().to_string();
    let _ = tauri::async_runtime::spawn_blocking(move || {
        let removed = if let Ok(mut guard) = shared.lock() {
            let next_gen = guard
                .generations
                .get(&label)
                .copied()
                .unwrap_or(0)
                .wrapping_add(1);
            guard.generations.insert(label.clone(), next_gen);
            guard.active.remove(&label)
        } else {
            None
        };
        drop(removed);
    })
    .await;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        env, fs,
        sync::Arc,
        time::{SystemTime, UNIX_EPOCH},
    };

    #[test]
    fn filters_ignored_directories_and_atomic_temp_files() {
        let root = PathBuf::from("D:\\workspace");
        assert!(should_ignore_watch_path(
            &root,
            &root.join(".git\\index.lock")
        ));
        assert!(should_ignore_watch_path(
            &root,
            &root.join("node_modules\\pkg\\README.md")
        ));
        assert!(should_ignore_watch_path(
            &root,
            &root.join("docs\\.folio-123456.tmp")
        ));
        assert!(!should_ignore_watch_path(
            &root,
            &root.join("docs\\guide.md")
        ));

        // Context-aware + .gitignore watch check on a real temp directory
        let suffix = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("time")
            .as_nanos();
        let temp_root = env::temp_dir().join(format!("folio-watch-ignore-{suffix}"));
        fs::create_dir_all(temp_root.join("build")).expect("mkdir build");
        fs::write(temp_root.join("build/plan.md"), "notes").expect("plan");
        fs::write(temp_root.join(".gitignore"), "ignored.md\n").expect("gi");
        fs::write(temp_root.join("ignored.md"), "skip").expect("ignored");

        assert!(!should_ignore_watch_path(&temp_root, &temp_root.join("build/plan.md")));
        assert!(should_ignore_watch_path(&temp_root, &temp_root.join("ignored.md")));
        assert!(!should_ignore_watch_path(&temp_root, &temp_root.join(".gitignore")));

        fs::write(temp_root.join("package.json"), "{}").expect("pkg");
        assert!(should_ignore_watch_path(&temp_root, &temp_root.join("build/plan.md")));

        // Verify UNC verbatim paths and verbatim drive paths normalize cleanly without corrupting UNC prefix
        let filtered = filter_watch_paths(
            &PathBuf::from(r"\\?\D:\workspace"),
            &[
                PathBuf::from(r"\\?\D:\workspace\notes.md"),
                PathBuf::from(r"\\?\UNC\fileserver\docs\readme.md"),
            ],
        );
        assert_eq!(
            filtered,
            vec![
                r"D:\workspace\notes.md".to_string(),
                r"\\fileserver\docs\readme.md".to_string(),
            ]
        );

        fs::remove_dir_all(temp_root).expect("cleanup");
    }

    #[test]
    fn coalesces_burst_events_into_single_debounced_notification() {
        let root = PathBuf::from("D:\\workspace");
        let (tx, rx) = mpsc::channel::<WatchSignal>();
        let received = Arc::new(Mutex::new(Vec::<WorkspaceChangeEvent>::new()));
        let recv_clone = received.clone();

        let worker = spawn_debounce_worker(
            root.clone(),
            "D:\\workspace".into(),
            Arc::new(AtomicBool::new(false)),
            rx,
            move |ev| {
                recv_clone.lock().expect("lock").push(ev);
            },
        );

        tx.send(WatchSignal::Paths(vec![
            root.join("a.md"),
            root.join(".git\\HEAD"),
            root.join(".folio-999.tmp"),
        ]))
        .expect("send 1");
        tx.send(WatchSignal::Paths(vec![
            root.join("b.json"),
            root.join("a.md"),
        ]))
        .expect("send 2");

        thread::sleep(Duration::from_millis(320));
        tx.send(WatchSignal::Stop).expect("stop");
        worker.join().expect("join");

        let events = received.lock().expect("lock");
        assert_eq!(events.len(), 1);
        assert_eq!(events[0].root, "D:\\workspace");
        let mut sorted = events[0].paths.clone();
        sorted.sort();
        assert_eq!(
            sorted,
            vec![
                root.join("a.md").to_string_lossy().into_owned(),
                root.join("b.json").to_string_lossy().into_owned(),
            ]
        );
    }

    #[test]
    fn detects_real_file_modification_on_disk() {
        let suffix = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("time")
            .as_nanos();
        let root = env::temp_dir().join(format!("folio-watch-{suffix}"));
        fs::create_dir_all(&root).expect("mkdir");
        let note = root.join("live.md");
        fs::write(&note, "# Initial").expect("seed");

        let (tx, rx) = mpsc::channel::<WatchSignal>();
        let (done_tx, done_rx) = mpsc::channel::<WorkspaceChangeEvent>();
        let canonical = root.canonicalize().expect("canon");

        let worker = spawn_debounce_worker(
            canonical.clone(),
            root.to_string_lossy().into_owned(),
            Arc::new(AtomicBool::new(false)),
            rx,
            move |ev| {
                let _ = done_tx.send(ev);
            },
        );

        let cb_tx = tx.clone();
        let mut watcher =
            notify::recommended_watcher(move |result: notify::Result<Event>| match result {
                Ok(event) if is_relevant_event_kind(&event.kind) && !event.paths.is_empty() => {
                    let _ = cb_tx.send(WatchSignal::Paths(event.paths));
                }
                _ => {}
            })
            .expect("watcher");
        watcher
            .watch(&canonical, RecursiveMode::Recursive)
            .expect("watch");

        fs::write(&note, "# Updated externally").expect("modify");

        let event = done_rx
            .recv_timeout(Duration::from_secs(3))
            .expect("expected live watch event");
        assert!(event
            .paths
            .iter()
            .any(|p| p.to_lowercase().ends_with("live.md")));

        drop(watcher);
        let _ = tx.send(WatchSignal::Stop);
        worker.join().expect("join");
        fs::remove_dir_all(&root).expect("cleanup");
    }

    #[test]
    fn handles_unicode_case_length_changes_in_relative_watch_parts() {
        // 'İ' (U+0130, 2 UTF-8 bytes) lowercases to "i\u{307}" (3 UTF-8 bytes); must never panic on slice boundary
        let root = PathBuf::from("D:\\İdocs\\proj");
        let path = PathBuf::from("d:\\i\u{307}docs\\PROJ\\notes\\guide.md");
        let parts = relative_watch_parts(&root, &path);
        assert_eq!(parts, vec!["notes".to_string(), "guide.md".to_string()]);
    }

    #[test]
    fn ignores_gitignore_inside_ignored_dirs_and_stops_immediately_on_stop_flag() {
        let root = PathBuf::from("D:\\workspace");
        assert!(should_ignore_watch_path(
            &root,
            &root.join("node_modules\\pkg\\.gitignore")
        ));
        assert!(should_ignore_watch_path(
            &root,
            &root.join(".git\\.gitignore")
        ));
        assert!(!should_ignore_watch_path(&root, &root.join(".gitignore")));
        assert!(!should_ignore_watch_path(
            &root,
            &root.join("docs\\.gitignore")
        ));

        // Pre-fill channel with backlog, then set stop_flag before worker drains
        let (tx, rx) = mpsc::channel::<WatchSignal>();
        for i in 0..200 {
            tx.send(WatchSignal::Paths(vec![root.join(format!("file-{i}.md"))]))
                .expect("send backlog");
        }
        let stop_flag = Arc::new(AtomicBool::new(true));
        let emitted = Arc::new(Mutex::new(0usize));
        let emitted_clone = emitted.clone();
        let worker = spawn_debounce_worker(
            root.clone(),
            "D:\\workspace".into(),
            stop_flag,
            rx,
            move |_| {
                *emitted_clone.lock().expect("lock") += 1;
            },
        );
        worker.join().expect("worker should exit immediately");
        assert_eq!(*emitted.lock().expect("lock"), 0);
    }

    #[test]
    fn rebases_canonical_watch_paths_onto_logical_root_and_tracks_generations() {
        let canonical = PathBuf::from("D:\\real\\notes");
        let logical = PathBuf::from("W:\\notes");
        let kept = filter_watch_paths_rebased(
            &canonical,
            &logical,
            &[
                canonical.join("docs\\guide.md"),
                canonical.join(".git\\HEAD"),
                canonical.join(".folio-tmp-123.tmp"),
            ],
        );
        assert_eq!(kept.len(), 1);
        assert_eq!(kept[0], logical.join("docs\\guide.md").to_string_lossy());

        let watcher = WorkspaceWatcher::default();
        watcher.unwatch_label("main");
        watcher.unwatch_label("main");
        let state = watcher.0.lock().expect("lock");
        assert_eq!(state.generations.get("main").copied(), Some(2));
    }

    #[test]
    fn continuous_ignored_events_do_not_starve_pending_workspace_changes() {
        let root = PathBuf::from("D:\\workspace");
        let (tx, rx) = mpsc::channel::<WatchSignal>();
        let (emit_tx, emit_rx) = mpsc::channel::<WorkspaceChangeEvent>();

        let worker = spawn_debounce_worker(
            root.clone(),
            "D:\\workspace".into(),
            Arc::new(AtomicBool::new(false)),
            rx,
            move |ev| {
                let _ = emit_tx.send(ev);
            },
        );

        let started = Instant::now();
        tx.send(WatchSignal::Paths(vec![root.join("changed.md")]))
            .expect("send real change");

        // Continuously flood ignored events faster than DEBOUNCE_DELAY; pending change must still flush
        let feeder_tx = tx.clone();
        let feeder_root = root.clone();
        let stop_feeder = Arc::new(AtomicBool::new(false));
        let stop_feeder_clone = stop_feeder.clone();
        let feeder = thread::spawn(move || {
            while !stop_feeder_clone.load(Ordering::SeqCst) {
                if feeder_tx
                    .send(WatchSignal::Paths(vec![
                        feeder_root.join(".git\\index.lock"),
                        feeder_root.join(".folio-123.tmp"),
                    ]))
                    .is_err()
                {
                    break;
                }
                thread::sleep(Duration::from_millis(15));
            }
        });

        let emitted = emit_rx
            .recv_timeout(MAX_BURST_DELAY + Duration::from_millis(300))
            .expect("pending real change must not be starved by continuous ignored events");
        let elapsed = started.elapsed();
        stop_feeder.store(true, Ordering::SeqCst);
        let _ = feeder.join();

        assert!(
            emitted
                .paths
                .iter()
                .any(|p| p.to_lowercase().ends_with("changed.md")),
            "expected changed.md in emitted paths, got: {:?}",
            emitted.paths
        );
        assert!(
            elapsed <= MAX_BURST_DELAY + Duration::from_millis(250),
            "pending change flushed too late ({elapsed:?}) under continuous ignored events"
        );

        let _ = tx.send(WatchSignal::Stop);
        worker.join().expect("join");

        // Also verify MAX_BURST_DELAY cap triggers even when the event crossing max_burst_delay is ignored
        let (tx2, rx2) = mpsc::channel::<WatchSignal>();
        let (emit_tx2, emit_rx2) = mpsc::channel::<WorkspaceChangeEvent>();
        let worker2 = spawn_debounce_worker_with_delays(
            root.clone(),
            "D:\\workspace".into(),
            Arc::new(AtomicBool::new(false)),
            rx2,
            Duration::from_millis(80),
            Duration::from_millis(120),
            move |ev| {
                let _ = emit_tx2.send(ev);
            },
        );

        tx2.send(WatchSignal::Paths(vec![root.join("burst-1.md")]))
            .expect("send burst-1");
        thread::sleep(Duration::from_millis(50));
        tx2.send(WatchSignal::Paths(vec![root.join("burst-2.md")]))
            .expect("send burst-2");
        thread::sleep(Duration::from_millis(50));
        tx2.send(WatchSignal::Paths(vec![root.join("burst-3.md")]))
            .expect("send burst-3");
        // Now send only ignored events past max_burst_delay (120ms), faster than debounce (80ms)
        let stop2 = Arc::new(AtomicBool::new(false));
        let stop2_clone = stop2.clone();
        let tx2_clone = tx2.clone();
        let root2 = root.clone();
        let feeder2 = thread::spawn(move || {
            while !stop2_clone.load(Ordering::SeqCst) {
                if tx2_clone
                    .send(WatchSignal::Paths(vec![root2.join(".git\\HEAD")]))
                    .is_err()
                {
                    break;
                }
                thread::sleep(Duration::from_millis(10));
            }
        });

        let burst_ev = emit_rx2
            .recv_timeout(Duration::from_millis(300))
            .expect("burst must flush at max_burst_delay even when followed by ignored events");
        stop2.store(true, Ordering::SeqCst);
        let _ = feeder2.join();
        assert_eq!(burst_ev.paths.len(), 3);

        let _ = tx2.send(WatchSignal::Stop);
        worker2.join().expect("join worker2");
    }

    #[test]
    fn round18_rescan_signal_flushes_empty_paths_for_full_workspace_refresh() {
        let root = env::temp_dir().join("folio-watcher-rescan-test");
        let (tx, rx) = mpsc::channel::<WatchSignal>();
        let (emit_tx, emit_rx) = mpsc::channel::<WorkspaceChangeEvent>();
        let worker = spawn_debounce_worker_with_delays(
            root.clone(),
            "D:\\workspace".into(),
            Arc::new(AtomicBool::new(false)),
            rx,
            Duration::from_millis(30),
            Duration::from_millis(100),
            move |ev| {
                let _ = emit_tx.send(ev);
            },
        );

        tx.send(WatchSignal::Paths(vec![root.join("a.md")]))
            .expect("send path");
        tx.send(WatchSignal::Rescan).expect("send rescan");

        let emitted = emit_rx
            .recv_timeout(Duration::from_millis(300))
            .expect("rescan signal must trigger workspace-changed emission");
        assert_eq!(emitted.root, "D:\\workspace");
        assert!(
            emitted.paths.is_empty(),
            "rescan signal should clear pending paths to trigger full refresh, got {:?}",
            emitted.paths
        );

        let _ = tx.send(WatchSignal::Stop);
        worker.join().expect("join worker");
    }
}
