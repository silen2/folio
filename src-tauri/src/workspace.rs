use crate::ignore_rules::IgnoreStack;
use serde::Serialize;
use std::{
    env,
    fs::{self, File},
    io::Write,
    path::{Component, Path, PathBuf},
    process::Command,
    time::{SystemTime, UNIX_EPOCH},
};

#[derive(Debug, Serialize, PartialEq, Eq)]
pub struct FileNode {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub extension: Option<String>,
    pub children: Option<Vec<FileNode>>,
}
#[derive(Serialize)]
pub struct StartupFile {
    pub path: String,
    pub workspace: String,
}
#[derive(Debug, Serialize, PartialEq, Eq)]
pub struct DropTarget {
    pub workspace: String,
    pub file: Option<String>,
}
#[derive(Debug, Serialize, PartialEq, Eq)]
pub struct SearchResult {
    pub path: String,
    pub line: usize,
    pub text: String,
}

pub fn supported(path: &Path, extensions: &[String]) -> Option<String> {
    let kind = match path.extension()?.to_string_lossy().to_lowercase().as_str() {
        "md" => "md",
        "json" => "json",
        "txt" => "text",
        "csv" => "csv",
        _ => return None,
    };
    extensions
        .iter()
        .any(|item| item == kind)
        .then(|| kind.to_string())
}
const MAX_SEARCH_FILE_BYTES: u64 = 5 * 1024 * 1024;
const MAX_SEARCH_RESULTS: usize = 500;
const MAX_IMAGE_FILE_BYTES: u64 = 20 * 1024 * 1024;

fn image_mime_type(path: &Path) -> Option<&'static str> {
    match path.extension()?.to_string_lossy().to_lowercase().as_str() {
        "png" => Some("image/png"),
        "jpg" | "jpeg" => Some("image/jpeg"),
        "gif" => Some("image/gif"),
        "webp" => Some("image/webp"),
        "svg" => Some("image/svg+xml"),
        "bmp" => Some("image/bmp"),
        "ico" => Some("image/x-icon"),
        "avif" => Some("image/avif"),
        _ => None,
    }
}

pub(crate) fn encode_base64(input: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(input.len().div_ceil(3) * 4);
    for chunk in input.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = chunk.get(1).copied().unwrap_or(0) as u32;
        let b2 = chunk.get(2).copied().unwrap_or(0) as u32;
        let triple = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((triple >> 18) & 0x3f) as usize] as char);
        out.push(TABLE[((triple >> 12) & 0x3f) as usize] as char);
        if chunk.len() > 1 {
            out.push(TABLE[((triple >> 6) & 0x3f) as usize] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(TABLE[(triple & 0x3f) as usize] as char);
        } else {
            out.push('=');
        }
    }
    out
}

pub(crate) fn decode_base64(input: &str) -> Result<Vec<u8>, String> {
    fn val(byte: u8) -> Option<u8> {
        match byte {
            b'A'..=b'Z' => Some(byte - b'A'),
            b'a'..=b'z' => Some(byte - b'a' + 26),
            b'0'..=b'9' => Some(byte - b'0' + 52),
            b'+' => Some(62),
            b'/' => Some(63),
            _ => None,
        }
    }

    let cleaned: Vec<u8> = input
        .bytes()
        .filter(|b| !b.is_ascii_whitespace())
        .collect();
    if cleaned.len() % 4 != 0 {
        return Err("Invalid base64 payload length.".into());
    }
    let mut out = Vec::with_capacity((cleaned.len() / 4) * 3);
    for chunk in cleaned.chunks_exact(4) {
        let a = val(chunk[0]).ok_or_else(|| "Invalid base64 character.".to_string())?;
        let b = val(chunk[1]).ok_or_else(|| "Invalid base64 character.".to_string())?;
        out.push((a << 2) | (b >> 4));
        if chunk[2] != b'=' {
            let c = val(chunk[2]).ok_or_else(|| "Invalid base64 character.".to_string())?;
            out.push((b << 4) | (c >> 2));
            if chunk[3] != b'=' {
                let d = val(chunk[3]).ok_or_else(|| "Invalid base64 character.".to_string())?;
                out.push((c << 6) | d);
            }
        }
    }
    Ok(out)
}

pub fn read_workspace_image_data_url(root: &Path, path: &Path) -> Result<String, String> {
    let (_, canonical) = resolve_workspace_path(root, path)?;
    if !canonical.is_file() {
        return Err("Image file does not exist.".into());
    }
    let mime = image_mime_type(&canonical)
        .ok_or_else(|| "Unsupported image format.".to_string())?;
    let meta = canonical.metadata().map_err(|error| error.to_string())?;
    if meta.len() > MAX_IMAGE_FILE_BYTES {
        return Err("Image file exceeds the 20 MB preview limit.".into());
    }
    let bytes = fs::read(&canonical).map_err(|error| error.to_string())?;
    Ok(format!("data:{mime};base64,{}", encode_base64(&bytes)))
}

#[tauri::command]
pub fn read_workspace_image(root: String, path: String) -> Result<String, String> {
    read_workspace_image_data_url(Path::new(&root), Path::new(&path))
}

pub fn save_workspace_image_in_workspace(
    root: &Path,
    dir: &Path,
    file_name: &str,
    base64_data: &str,
) -> Result<PathBuf, String> {
    if !valid_entry_name(file_name) {
        return Err("Invalid image file name.".into());
    }
    if image_mime_type(Path::new(file_name)).is_none() {
        return Err("Unsupported image file extension.".into());
    }
    let canonical_root = root.canonicalize().map_err(|error| error.to_string())?;
    let canonical_dir = if dir.exists() {
        dir.canonicalize().map_err(|error| error.to_string())?
    } else {
        let parent = dir
            .parent()
            .ok_or("The image directory has no parent directory.")?
            .canonicalize()
            .map_err(|error| error.to_string())?;
        if parent != canonical_root && !parent.starts_with(&canonical_root) {
            return Err("Image directory must belong to the current workspace.".into());
        }
        let dir_name = dir
            .file_name()
            .ok_or("Invalid image directory name.")?
            .to_string_lossy();
        if !valid_entry_name(&dir_name) {
            return Err("Invalid image directory name.".into());
        }
        let created = parent.join(dir_name.as_ref());
        fs::create_dir_all(&created).map_err(|error| error.to_string())?;
        created.canonicalize().map_err(|error| error.to_string())?
    };

    if canonical_dir != canonical_root && !canonical_dir.starts_with(&canonical_root) {
        return Err("Image directory must belong to the current workspace.".into());
    }

    let bytes = decode_base64(base64_data)?;
    if bytes.len() as u64 > MAX_IMAGE_FILE_BYTES {
        return Err("Pasted image exceeds the 20 MB limit.".into());
    }

    let target = canonical_dir.join(file_name);
    fs::write(&target, &bytes).map_err(|error| error.to_string())?;
    Ok(strip_verbatim_prefix(&target))
}

#[tauri::command]
pub fn save_workspace_image(
    root: String,
    dir: String,
    file_name: String,
    base64_data: String,
) -> Result<String, String> {
    save_workspace_image_in_workspace(Path::new(&root), Path::new(&dir), &file_name, &base64_data)
        .map(|path| path.to_string_lossy().into_owned())
}

pub fn export_text_file_to_path(path: &Path, content: &str) -> Result<(), String> {
    let ext = path
        .extension()
        .map(|ext| ext.to_string_lossy().to_lowercase())
        .unwrap_or_default();
    if !matches!(ext.as_str(), "html" | "htm" | "csv" | "md" | "txt" | "json") {
        return Err("Export target must use .html, .csv, .md, .txt, or .json.".into());
    }
    if let Some(parent) = path.parent() {
        if !parent.exists() {
            return Err("Export target directory does not exist.".into());
        }
    }
    fs::write(path, content.as_bytes()).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn export_text_file(path: String, content: String) -> Result<(), String> {
    export_text_file_to_path(Path::new(&path), &content)
}

#[tauri::command]
pub fn reveal_in_explorer(path: String) -> Result<(), String> {
    let raw = Path::new(&path);
    if !raw.exists() {
        return Err("Target file or folder does not exist.".into());
    }
    let clean = strip_verbatim_prefix(&raw.canonicalize().map_err(|error| error.to_string())?);

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        if clean.is_file() {
            let escaped = clean.to_string_lossy().replace('"', "");
            Command::new("explorer.exe")
                .raw_arg(format!("/select,\"{escaped}\""))
                .spawn()
                .map_err(|error| error.to_string())?;
        } else {
            Command::new("explorer.exe")
                .arg(&clean)
                .spawn()
                .map_err(|error| error.to_string())?;
        }
        return Ok(());
    }

    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .arg("-R")
            .arg(&clean)
            .spawn()
            .map_err(|error| error.to_string())?;
        return Ok(());
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        let target_dir = if clean.is_dir() {
            clean.as_path()
        } else {
            clean.parent().unwrap_or(clean.as_path())
        };
        Command::new("xdg-open")
            .arg(target_dir)
            .spawn()
            .map_err(|error| error.to_string())?;
        return Ok(());
    }
}

pub fn validate_external_url(url: &str) -> Result<String, String> {
    let trimmed = url.trim();
    if trimmed.is_empty()
        || trimmed.chars().any(|ch| ch.is_control())
        || trimmed.len() > 2048
    {
        return Err("Invalid external URL.".into());
    }
    let lower = trimmed.to_ascii_lowercase();
    if !(lower.starts_with("https://")
        || lower.starts_with("http://")
        || lower.starts_with("mailto:"))
    {
        return Err("Only http://, https://, and mailto: links can be opened externally.".into());
    }
    Ok(trimmed.to_string())
}

#[tauri::command]
pub fn open_external_url(url: String) -> Result<(), String> {
    let safe = validate_external_url(&url)?;

    #[cfg(target_os = "windows")]
    {
        Command::new("rundll32")
            .args(["url.dll,FileProtocolHandler", &safe])
            .spawn()
            .map_err(|error| error.to_string())?;
        return Ok(());
    }

    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .arg(&safe)
            .spawn()
            .map_err(|error| error.to_string())?;
        return Ok(());
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        Command::new("xdg-open")
            .arg(&safe)
            .spawn()
            .map_err(|error| error.to_string())?;
        return Ok(());
    }
}

fn scan_with_ignore(path: &Path, extensions: &[String], ignore: &IgnoreStack) -> Vec<FileNode> {
    let mut nodes = fs::read_dir(path)
        .ok()
        .into_iter()
        .flatten()
        .filter_map(|entry| {
            let entry = entry.ok()?;
            let item = entry.path();
            let name = entry.file_name().to_string_lossy().into_owned();
            let is_dir = item.is_dir();
            if ignore.should_ignore(path, &item, &name, is_dir) {
                return None;
            }
            if is_dir {
                let child_ignore = ignore.enter_dir(&item);
                Some(FileNode {
                    name,
                    path: item.to_string_lossy().into_owned(),
                    is_dir: true,
                    extension: None,
                    children: Some(scan_with_ignore(&item, extensions, &child_ignore)),
                })
            } else {
                supported(&item, extensions).map(|extension| FileNode {
                    name,
                    path: item.to_string_lossy().into_owned(),
                    is_dir: false,
                    extension: Some(extension),
                    children: None,
                })
            }
        })
        .collect::<Vec<_>>();
    nodes.sort_by_key(|node| (!node.is_dir, node.name.to_lowercase()));
    nodes
}

pub fn scan(path: &Path, extensions: &[String]) -> Vec<FileNode> {
    let ignore = IgnoreStack::for_root(path);
    scan_with_ignore(path, extensions, &ignore)
}
pub fn scan_root(path: &Path, extensions: &[String]) -> Result<Vec<FileNode>, String> {
    if !path.exists() {
        return Err("Workspace folder does not exist or has been deleted.".into());
    }
    if !path.is_dir() {
        return Err("Workspace path is not a folder.".into());
    }
    fs::read_dir(path).map_err(|error| error.to_string())?;
    Ok(scan(path, extensions))
}

#[tauri::command]
pub fn scan_workspace(root: String, extensions: Vec<String>) -> Result<Vec<FileNode>, String> {
    scan_root(Path::new(&root), &extensions)
}

pub fn filter_existing_dirs(paths: &[String]) -> Vec<String> {
    paths
        .iter()
        .filter(|path| Path::new(path).is_dir())
        .cloned()
        .collect()
}

#[tauri::command]
pub async fn filter_existing_directories(paths: Vec<String>) -> Vec<String> {
    tauri::async_runtime::spawn_blocking(move || filter_existing_dirs(&paths))
        .await
        .unwrap_or_default()
}
#[tauri::command]
pub fn read_text_file(path: String) -> Result<String, String> {
    fs::read_to_string(path).map_err(|error| error.to_string())
}
pub fn write_text_file_in_workspace(root: &Path, path: &Path, content: &str) -> Result<(), String> {
    let root = root.canonicalize().map_err(|error| error.to_string())?;
    let path = path.canonicalize().map_err(|error| error.to_string())?;
    if !path.is_file()
        || supported(
            &path,
            &["md".into(), "json".into(), "text".into(), "csv".into()],
        )
        .is_none()
    {
        return Err("Only existing Markdown, JSON, text, or CSV files can be saved.".into());
    }
    if !path.starts_with(&root) {
        return Err("The file must belong to the current workspace.".into());
    }
    let parent = path.parent().ok_or("The file has no parent directory.")?;
    let suffix = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|error| error.to_string())?
        .as_nanos();
    let temporary = parent.join(format!(".folio-{suffix}.tmp"));
    let result = (|| -> Result<(), String> {
        let mut file = File::create(&temporary).map_err(|error| error.to_string())?;
        file.write_all(content.as_bytes())
            .map_err(|error| error.to_string())?;
        file.sync_all().map_err(|error| error.to_string())?;
        fs::rename(&temporary, &path).map_err(|error| error.to_string())?;
        Ok(())
    })();
    if result.is_err() {
        let _ = fs::remove_file(&temporary);
    }
    result
}
#[tauri::command]
pub fn write_text_file(root: String, path: String, content: String) -> Result<(), String> {
    write_text_file_in_workspace(Path::new(&root), Path::new(&path), &content)
}
fn allowed_extensions() -> Vec<String> {
    vec!["md".into(), "json".into(), "text".into(), "csv".into()]
}
fn resolve_workspace_path(root: &Path, path: &Path) -> Result<(PathBuf, PathBuf), String> {
    let root = root.canonicalize().map_err(|error| error.to_string())?;
    let path = if path.exists() {
        path.canonicalize().map_err(|error| error.to_string())?
    } else {
        let parent = path
            .parent()
            .ok_or("The target path has no parent directory.")?
            .canonicalize()
            .map_err(|error| error.to_string())?;
        let name = path
            .file_name()
            .ok_or("The target path has no file name.")?;
        parent.join(name)
    };
    if path == root || !path.starts_with(&root) {
        return Err("The path must belong to the current workspace.".into());
    }
    Ok((root, path))
}
fn valid_entry_name(name: &str) -> bool {
    let path = Path::new(name);
    !name.trim().is_empty()
        && path.components().count() == 1
        && matches!(path.components().next(), Some(Component::Normal(_)))
}
pub fn create_workspace_entry_in_workspace(
    root: &Path,
    path: &Path,
    is_dir: bool,
) -> Result<(), String> {
    let (_, path) = resolve_workspace_path(root, path)?;
    if path.exists() {
        return Err("A file or folder with this name already exists.".into());
    }
    if is_dir {
        fs::create_dir(&path).map_err(|error| error.to_string())
    } else if supported(&path, &allowed_extensions()).is_none() {
        Err("New files must use .md, .json, .txt, or .csv.".into())
    } else {
        File::create(&path)
            .and_then(|file| file.sync_all())
            .map_err(|error| error.to_string())
    }
}
#[tauri::command]
pub fn create_workspace_entry(root: String, path: String, is_dir: bool) -> Result<(), String> {
    create_workspace_entry_in_workspace(Path::new(&root), Path::new(&path), is_dir)
}
pub fn rename_workspace_entry_in_workspace(
    root: &Path,
    path: &Path,
    new_name: &str,
) -> Result<PathBuf, String> {
    if !valid_entry_name(new_name) {
        return Err("The new name must not contain a path.".into());
    }
    let (_, path) = resolve_workspace_path(root, path)?;
    let target = path
        .parent()
        .ok_or("The target path has no parent directory.")?
        .join(new_name);
    if target.exists() {
        return Err("A file or folder with this name already exists.".into());
    }
    if path.is_file() && supported(&target, &allowed_extensions()).is_none() {
        return Err("Files must use .md, .json, .txt, or .csv.".into());
    }
    fs::rename(&path, &target).map_err(|error| error.to_string())?;
    Ok(strip_verbatim_prefix(&target))
}
#[tauri::command]
pub fn rename_workspace_entry(
    root: String,
    path: String,
    new_name: String,
) -> Result<String, String> {
    rename_workspace_entry_in_workspace(Path::new(&root), Path::new(&path), &new_name)
        .map(|path| path.to_string_lossy().into_owned())
}
pub(crate) fn strip_verbatim_prefix(path: &Path) -> PathBuf {
    let text = path.to_string_lossy();
    if let Some(stripped) = text.strip_prefix(r"\\?\UNC\") {
        return PathBuf::from(format!(r"\\{stripped}"));
    }
    if let Some(stripped) = text.strip_prefix(r"\\?\") {
        return PathBuf::from(stripped);
    }
    path.to_path_buf()
}

fn delete_workspace_entry_with<F>(root: &Path, path: &Path, deleter: F) -> Result<(), String>
where
    F: FnOnce(&Path) -> Result<(), String>,
{
    let (_, canonical) = resolve_workspace_path(root, path)?;
    let normalized = strip_verbatim_prefix(&canonical);
    deleter(&normalized)
}

pub fn delete_workspace_entry_in_workspace(root: &Path, path: &Path) -> Result<(), String> {
    delete_workspace_entry_with(root, path, |target| {
        trash::delete(target).map_err(|error| error.to_string())
    })
}
#[tauri::command]
pub fn delete_workspace_entry(root: String, path: String) -> Result<(), String> {
    delete_workspace_entry_in_workspace(Path::new(&root), Path::new(&path))
}
#[tauri::command]
pub fn startup_file() -> Option<StartupFile> {
    let supported_types = vec![
        "md".to_string(),
        "json".to_string(),
        "text".to_string(),
        "csv".to_string(),
    ];
    env::args_os().skip(1).find_map(|argument| {
        let path = PathBuf::from(argument);
        if !path.is_file() || supported(&path, &supported_types).is_none() {
            return None;
        }
        let path = strip_verbatim_prefix(&path.canonicalize().ok()?);
        Some(StartupFile {
            path: path.to_string_lossy().into_owned(),
            workspace: path.parent()?.to_string_lossy().into_owned(),
        })
    })
}
enum LineMatcher {
    PlainInsensitive(String),
    PlainSensitive(String),
    Regex(regex::Regex),
}

impl LineMatcher {
    fn build(query: &str, case_sensitive: bool, is_regex: bool) -> Result<Option<Self>, String> {
        let trimmed = query.trim();
        if trimmed.is_empty() {
            return Ok(None);
        }
        if is_regex {
            let compiled = regex::RegexBuilder::new(trimmed)
                .case_insensitive(!case_sensitive)
                .build()
                .map_err(|error| format!("Invalid regular expression: {error}"))?;
            Ok(Some(Self::Regex(compiled)))
        } else if case_sensitive {
            Ok(Some(Self::PlainSensitive(trimmed.to_string())))
        } else {
            Ok(Some(Self::PlainInsensitive(trimmed.to_lowercase())))
        }
    }

    fn is_match(&self, line: &str) -> bool {
        match self {
            Self::PlainInsensitive(needle) => line.to_lowercase().contains(needle),
            Self::PlainSensitive(needle) => line.contains(needle),
            Self::Regex(re) => re.is_match(line),
        }
    }
}

fn collect_files_with_matcher(
    path: &Path,
    extensions: &[String],
    matcher: &LineMatcher,
    ignore: &IgnoreStack,
    results: &mut Vec<SearchResult>,
) {
    if results.len() >= MAX_SEARCH_RESULTS {
        return;
    }
    let Ok(read_dir) = fs::read_dir(path) else {
        return;
    };
    let mut entries: Vec<_> = read_dir.flatten().collect();
    entries.sort_by(|left, right| {
        let left_is_dir = left.path().is_dir();
        let right_is_dir = right.path().is_dir();
        left_is_dir
            .cmp(&right_is_dir)
            .then_with(|| {
                left.file_name()
                    .to_string_lossy()
                    .to_lowercase()
                    .cmp(&right.file_name().to_string_lossy().to_lowercase())
            })
    });
    for entry in entries {
        if results.len() >= MAX_SEARCH_RESULTS {
            break;
        }
        let item = entry.path();
        let name = entry.file_name().to_string_lossy().into_owned();
        let is_dir = item.is_dir();
        if ignore.should_ignore(path, &item, &name, is_dir) {
            continue;
        }
        if is_dir {
            let child_ignore = ignore.enter_dir(&item);
            collect_files_with_matcher(&item, extensions, matcher, &child_ignore, results);
        } else if supported(&item, extensions).is_some() {
            let within_limit = item
                .metadata()
                .map(|meta| meta.len() <= MAX_SEARCH_FILE_BYTES)
                .unwrap_or(false);
            if !within_limit {
                continue;
            }
            if let Ok(text) = fs::read_to_string(&item) {
                for (index, line) in text.lines().enumerate() {
                    if matcher.is_match(line) {
                        results.push(SearchResult {
                            path: item.to_string_lossy().into_owned(),
                            line: index + 1,
                            text: line.to_string(),
                        });
                        if results.len() >= MAX_SEARCH_RESULTS {
                            break;
                        }
                    }
                }
            }
        }
    }
}

pub fn collect_files_with_options(
    path: &Path,
    extensions: &[String],
    query: &str,
    case_sensitive: bool,
    is_regex: bool,
    results: &mut Vec<SearchResult>,
) -> Result<(), String> {
    let Some(matcher) = LineMatcher::build(query, case_sensitive, is_regex)? else {
        return Ok(());
    };
    let ignore = IgnoreStack::for_root(path);
    collect_files_with_matcher(path, extensions, &matcher, &ignore, results);
    Ok(())
}

#[cfg(test)]
pub fn collect_files(
    path: &Path,
    extensions: &[String],
    query: &str,
    results: &mut Vec<SearchResult>,
) {
    let _ = collect_files_with_options(path, extensions, query, false, false, results);
}

#[tauri::command]
pub fn search_workspace(
    root: String,
    extensions: Vec<String>,
    query: String,
    case_sensitive: Option<bool>,
    is_regex: Option<bool>,
) -> Result<Vec<SearchResult>, String> {
    let mut results = Vec::new();
    collect_files_with_options(
        &PathBuf::from(root),
        &extensions,
        &query,
        case_sensitive.unwrap_or(false),
        is_regex.unwrap_or(false),
        &mut results,
    )?;
    Ok(results)
}

pub fn resolve_drop_path(raw: &Path) -> Result<DropTarget, String> {
    if !raw.exists() {
        return Err("The dropped path does not exist.".into());
    }
    let canonical = strip_verbatim_prefix(&raw.canonicalize().map_err(|error| error.to_string())?);
    if canonical.is_dir() {
        return Ok(DropTarget {
            workspace: canonical.to_string_lossy().into_owned(),
            file: None,
        });
    }
    if canonical.is_file() && supported(&canonical, &allowed_extensions()).is_some() {
        let parent = canonical
            .parent()
            .ok_or("The dropped file has no parent directory.")?;
        return Ok(DropTarget {
            workspace: parent.to_string_lossy().into_owned(),
            file: Some(canonical.to_string_lossy().into_owned()),
        });
    }
    Err("Only folders or Markdown (.md), JSON (.json), text (.txt), and CSV (.csv) files can be opened.".into())
}

#[tauri::command]
pub fn resolve_drop_target(path: String) -> Result<DropTarget, String> {
    resolve_drop_path(Path::new(&path))
}

pub fn resolve_cli_targets(args: &[String], cwd: Option<&str>) -> Vec<DropTarget> {
    let mut targets = Vec::new();
    let mut seen = std::collections::HashSet::new();

    for raw in args.iter().skip(1) {
        let trimmed = raw.trim();
        if trimmed.is_empty() || trimmed.starts_with('-') {
            continue;
        }
        let candidate = PathBuf::from(trimmed);
        let resolved_input = if candidate.is_absolute() {
            candidate
        } else if let Some(base) = cwd {
            Path::new(base).join(candidate)
        } else {
            candidate
        };
        if let Ok(target) = resolve_drop_path(&resolved_input) {
            let dedup_key = format!(
                "{}|{}",
                target.workspace.to_lowercase(),
                target.file.as_deref().unwrap_or("").to_lowercase()
            );
            if seen.insert(dedup_key) {
                targets.push(target);
            }
        }
    }
    targets
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};
    fn fixture() -> PathBuf {
        let suffix = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("time")
            .as_nanos();
        let root = env::temp_dir().join(format!("bettermd-{suffix}"));
        fs::create_dir_all(root.join("docs")).expect("dir");
        fs::write(root.join("README.md"), "BetterMD\nwelcome").expect("md");
        fs::write(root.join("docs/config.json"), "{\"name\":\"bettermd\"}").expect("json");
        fs::write(root.join("image.png"), "ignored").expect("image");
        root
    }
    #[test]
    fn filters_supported_types() {
        let kinds = vec!["md".into(), "json".into()];
        assert_eq!(supported(Path::new("README.MD"), &kinds), Some("md".into()));
        assert_eq!(supported(Path::new("notes.txt"), &kinds), None);
    }
    #[test]
    fn scans_nested_workspace() {
        let root = fixture();
        let nodes = scan(&root, &["md".into(), "json".into()]);
        assert_eq!(nodes.len(), 2);
        assert!(nodes[0].is_dir);
        assert_eq!(
            nodes[0].children.as_ref().expect("children")[0].name,
            "config.json"
        );
        assert_eq!(nodes[1].name, "README.md");
        fs::remove_dir_all(root).expect("cleanup");
    }
    #[test]
    fn searches_case_insensitively() {
        let root = fixture();
        let mut results = Vec::new();
        collect_files(
            &root,
            &["md".into(), "json".into()],
            "BETTERMD",
            &mut results,
        );
        assert_eq!(results.len(), 2);
        assert!(results.iter().all(|result| result.line == 1));
        fs::remove_dir_all(root).expect("cleanup");
    }
    #[test]
    fn searches_with_case_sensitivity_and_regex() {
        let root = fixture();
        let mut sensitive = Vec::new();
        collect_files_with_options(
            &root,
            &["md".into(), "json".into()],
            "BetterMD",
            true,
            false,
            &mut sensitive,
        )
        .expect("case-sensitive search");
        assert_eq!(sensitive.len(), 1);
        assert!(sensitive[0].path.ends_with("README.md"));

        let mut regex_hits = Vec::new();
        collect_files_with_options(
            &root,
            &["md".into(), "json".into()],
            r"wel\w+|name.*better",
            false,
            true,
            &mut regex_hits,
        )
        .expect("regex search");
        assert_eq!(regex_hits.len(), 2);

        let err = collect_files_with_options(
            &root,
            &["md".into()],
            "[unclosed",
            false,
            true,
            &mut Vec::new(),
        )
        .expect_err("invalid regex must error");
        assert!(err.contains("Invalid regular expression"));
        fs::remove_dir_all(root).expect("cleanup");
    }
    #[test]
    fn writes_supported_file_inside_workspace() {
        let root = fixture();
        let file = root.join("README.md");
        write_text_file_in_workspace(&root, &file, "saved content").expect("write");
        assert_eq!(fs::read_to_string(&file).expect("read"), "saved content");
        fs::remove_dir_all(root).expect("cleanup");
    }
    #[test]
    fn refuses_to_write_outside_workspace() {
        let root = fixture();
        let outside = env::temp_dir().join("bettermd-outside.md");
        fs::write(&outside, "keep me").expect("outside fixture");
        let error = write_text_file_in_workspace(&root, &outside, "overwrite")
            .expect_err("outside write must fail");
        assert!(error.contains("current workspace"));
        assert_eq!(fs::read_to_string(&outside).expect("read"), "keep me");
        fs::remove_file(outside).expect("cleanup outside");
        fs::remove_dir_all(root).expect("cleanup");
    }
    #[test]
    fn creates_and_renames_supported_entries_inside_workspace() {
        let root = fixture();
        let new_file = root.join("note.md");
        create_workspace_entry_in_workspace(&root, &new_file, false).expect("create file");
        let renamed = rename_workspace_entry_in_workspace(&root, &new_file, "renamed.md")
            .expect("rename file");
        assert!(renamed.exists());
        assert!(create_workspace_entry_in_workspace(&root, &root.join("folder"), true).is_ok());
        fs::remove_dir_all(root).expect("cleanup");
    }
    #[test]
    fn rejects_unsafe_entry_paths_and_deletes_workspace_files() {
        let root = fixture();
        let invalid = create_workspace_entry_in_workspace(&root, &root.join("bad.exe"), false)
            .expect_err("unsupported type must fail");
        assert!(invalid.contains(".md"));
        let source = root.join("README.md");
        assert!(rename_workspace_entry_in_workspace(&root, &source, "../outside.md").is_err());

        // Verify deletion routes through normalized non-verbatim path without polluting real OS Recycle Bin
        let mut trashed = Vec::new();
        delete_workspace_entry_with(&root, &source, |target| {
            let text = target.to_string_lossy().into_owned();
            assert!(!text.starts_with(r"\\?\"), "verbatim prefix should be stripped for OS trash");
            trashed.push(target.to_path_buf());
            fs::remove_file(target).map_err(|e| e.to_string())
        })
        .expect("trash file");
        assert_eq!(trashed.len(), 1);
        assert!(!source.exists());

        // Refuses deleting the workspace root itself or paths outside workspace
        assert!(delete_workspace_entry_with(&root, &root, |_| Ok(())).is_err());
        let outside = env::temp_dir().join("folio-outside-delete-check.md");
        fs::write(&outside, "safe").expect("outside");
        assert!(delete_workspace_entry_with(&root, &outside, |_| Ok(())).is_err());
        fs::remove_file(outside).expect("cleanup outside");
        fs::remove_dir_all(root).expect("cleanup");
    }
    #[test]
    fn skips_ignored_directories_when_scanning_and_searching() {
        let root = fixture();
        fs::create_dir_all(root.join(".git")).expect("git dir");
        fs::create_dir_all(root.join("node_modules/pkg")).expect("nm dir");
        fs::write(root.join(".git/notes.md"), "BETTERMD hidden").expect("git md");
        fs::write(root.join("node_modules/pkg/README.md"), "BETTERMD dep").expect("nm md");

        let nodes = scan(&root, &["md".into(), "json".into()]);
        assert!(nodes.iter().all(|node| node.name != ".git" && node.name != "node_modules"));

        let mut results = Vec::new();
        collect_files(&root, &["md".into(), "json".into()], "BETTERMD", &mut results);
        assert_eq!(results.len(), 2);
        fs::remove_dir_all(root).expect("cleanup");
    }
    #[test]
    fn preserves_build_dir_in_plain_docs_and_respects_gitignore_rules() {
        let root = fixture();
        fs::create_dir_all(root.join("build")).expect("build dir");
        fs::write(root.join("build/roadmap.md"), "BETTERMD roadmap").expect("roadmap");
        fs::write(root.join("draft.md"), "BETTERMD draft").expect("draft");
        fs::write(root.join("keep.draft.md"), "BETTERMD keep").expect("keep");
        fs::write(root.join(".gitignore"), "draft.md\n*.draft.md\n!keep.draft.md\n").expect("gi");

        // No package.json/Cargo.toml -> build/ is visible & searchable; gitignored draft.md is hidden, negated keep.draft.md stays!
        let nodes = scan(&root, &["md".into(), "json".into()]);
        assert!(nodes.iter().any(|node| node.name == "build"));
        assert!(nodes.iter().all(|node| node.name != "draft.md"));
        assert!(nodes.iter().any(|node| node.name == "keep.draft.md"));

        let mut results = Vec::new();
        collect_files(&root, &["md".into()], "BETTERMD", &mut results);
        assert!(results.iter().any(|r| r.path.ends_with("roadmap.md")));
        assert!(results.iter().any(|r| r.path.ends_with("keep.draft.md")));
        assert!(results.iter().all(|r| !r.path.ends_with("draft.md") || r.path.ends_with("keep.draft.md")));

        // Once package.json is present beside build/, build/ is treated as build artifact & skipped
        fs::write(root.join("package.json"), "{}").expect("pkg");
        let code_nodes = scan(&root, &["md".into(), "json".into()]);
        assert!(code_nodes.iter().all(|node| node.name != "build"));
        fs::remove_dir_all(root).expect("cleanup");
    }
    #[test]
    fn resolves_dropped_folders_and_supported_files() {
        let root = fixture();
        let expected_root = strip_verbatim_prefix(&root.canonicalize().expect("canon root"));
        let dir_target = resolve_drop_path(&root).expect("drop folder");
        assert_eq!(dir_target.workspace, expected_root.to_string_lossy());
        assert!(!dir_target.workspace.starts_with(r"\\?\"));
        assert_eq!(dir_target.file, None);

        let md_path = root.join("README.md");
        let file_target = resolve_drop_path(&md_path).expect("drop md");
        assert_eq!(file_target.workspace, expected_root.to_string_lossy());
        let expected_md = strip_verbatim_prefix(&md_path.canonicalize().expect("canon md"));
        assert_eq!(
            file_target.file,
            Some(expected_md.to_string_lossy().into_owned())
        );

        assert!(resolve_drop_path(&root.join("image.png")).is_err());
        fs::remove_dir_all(root).expect("cleanup");
    }
    #[test]
    fn resolves_single_instance_cli_args_with_cwd_and_dedup() {
        let root = fixture();
        let args = vec![
            "folio.exe".to_string(),
            "--flag".to_string(),
            "README.md".to_string(),
            root.join("docs/config.json").to_string_lossy().into_owned(),
            "README.md".to_string(),
            "image.png".to_string(),
        ];
        let targets = resolve_cli_targets(&args, Some(&root.to_string_lossy()));
        assert_eq!(targets.len(), 2);
        assert!(targets[0].file.as_deref().unwrap_or("").ends_with("README.md"));
        assert!(targets[1].file.as_deref().unwrap_or("").ends_with("config.json"));
        fs::remove_dir_all(root).expect("cleanup");
    }
    #[test]
    fn validates_workspace_root_and_filters_existing_directories() {
        let root = fixture();
        let docs = root.join("docs");
        let missing = root.join("deleted-project");
        let file = root.join("README.md");

        assert!(scan_root(&root, &["md".into(), "json".into()]).is_ok());
        assert!(scan_root(&missing, &["md".into()]).is_err());
        assert!(scan_root(&file, &["md".into()]).is_err());

        let input = vec![
            root.to_string_lossy().into_owned(),
            missing.to_string_lossy().into_owned(),
            file.to_string_lossy().into_owned(),
            docs.to_string_lossy().into_owned(),
        ];
        let existing = filter_existing_dirs(&input);
        assert_eq!(
            existing,
            vec![
                root.to_string_lossy().into_owned(),
                docs.to_string_lossy().into_owned(),
            ]
        );
        fs::remove_dir_all(root).expect("cleanup");
    }

    #[test]
    fn reads_and_saves_workspace_images_safely_with_base64_roundtrip() {
        let root = fixture();
        let sample_png: &[u8] = &[0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01];
        let encoded = encode_base64(sample_png);
        assert_eq!(decode_base64(&encoded).expect("decode"), sample_png);

        let assets_dir = root.join("assets");
        let saved = save_workspace_image_in_workspace(&root, &assets_dir, "shot.png", &encoded)
            .expect("save image");
        assert!(saved.exists());
        assert!(!saved.to_string_lossy().starts_with(r"\\?\"));

        let data_url =
            read_workspace_image_data_url(&root, &saved).expect("read saved image data url");
        assert_eq!(data_url, format!("data:image/png;base64,{encoded}"));

        // Rejects unsafe extensions & path traversal outside workspace
        assert!(
            save_workspace_image_in_workspace(&root, &assets_dir, "bad.exe", &encoded).is_err()
        );
        assert!(
            save_workspace_image_in_workspace(&root, &env::temp_dir(), "escape.png", &encoded)
                .is_err()
        );
        let outside_img = env::temp_dir().join("folio-outside-img.png");
        fs::write(&outside_img, sample_png).expect("outside img");
        assert!(read_workspace_image_data_url(&root, &outside_img).is_err());
        fs::remove_file(outside_img).expect("cleanup outside");
        fs::remove_dir_all(root).expect("cleanup");
    }

    #[test]
    fn exports_allowed_formats_and_blocks_unsafe_extensions() {
        let root = fixture();
        let html_target = root.join("report.html");
        export_text_file_to_path(&html_target, "<h1>OK</h1>").expect("export html");
        assert_eq!(
            fs::read_to_string(&html_target).expect("read html"),
            "<h1>OK</h1>"
        );

        let csv_target = root.join("table.csv");
        export_text_file_to_path(&csv_target, "a,b\n1,2").expect("export csv");
        assert!(csv_target.exists());

        assert!(export_text_file_to_path(&root.join("run.exe"), "nope").is_err());
        assert!(export_text_file_to_path(&root.join("run.bat"), "nope").is_err());
        fs::remove_dir_all(root).expect("cleanup");
    }

    #[test]
    fn validates_external_url_whitelist() {
        assert!(validate_external_url("https://github.com/silen2/folio").is_ok());
        assert!(validate_external_url("http://localhost:1420").is_ok());
        assert!(validate_external_url("mailto:hi@example.com").is_ok());

        assert!(validate_external_url("file:///C:/Windows/win.ini").is_err());
        assert!(validate_external_url("javascript:alert(1)").is_err());
        assert!(validate_external_url("https://example.com\nmalicious").is_err());
        assert!(validate_external_url("").is_err());
    }
}
