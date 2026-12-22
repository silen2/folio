#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod ignore_rules;
mod watcher;
mod workspace;

use std::sync::Mutex;
use tauri::{Emitter, Manager};
use watcher::{unwatch_workspace, watch_workspace, WorkspaceWatcher};
use workspace::{
    copy_image_to_workspace_assets, create_workspace_entry, delete_workspace_entry,
    export_binary_file_base64, export_text_file, filter_existing_directories,
    list_workspace_assets, open_external_url, read_binary_file_base64, read_text_file,
    read_text_file_with_encoding, read_workspace_image, rename_workspace_entry,
    resolve_cli_targets, resolve_drop_target, reveal_in_explorer, save_workspace_image,
    scan_workspace, search_workspace, startup_file, startup_targets, write_binary_file_base64,
    write_text_file, DropTarget,
};

#[derive(Default)]
struct PendingOpenState {
    frontend_ready: bool,
    queued: Vec<DropTarget>,
}

#[derive(Default)]
struct PendingOpenTargets {
    inner: Mutex<PendingOpenState>,
}

impl PendingOpenTargets {
    /// Atomically checks readiness and either queues targets (returning `false`)
    /// or signals that the frontend is already listening and caller should emit immediately (`true`).
    fn enqueue_or_ready(&self, targets: &[DropTarget]) -> bool {
        let Ok(mut state) = self.inner.lock() else {
            return true;
        };
        if state.frontend_ready {
            return true;
        }
        for item in targets {
            let dup = state.queued.iter().any(|existing| {
                existing.workspace.eq_ignore_ascii_case(&item.workspace)
                    && existing.file.as_deref().map(str::to_lowercase)
                        == item.file.as_deref().map(str::to_lowercase)
            });
            if !dup {
                state.queued.push(item.clone());
            }
        }
        false
    }

    fn mark_ready_and_drain(&self) -> Vec<DropTarget> {
        let Ok(mut state) = self.inner.lock() else {
            return Vec::new();
        };
        state.frontend_ready = true;
        std::mem::take(&mut state.queued)
    }
}

#[tauri::command]
fn drain_pending_open_targets(state: tauri::State<'_, PendingOpenTargets>) -> Vec<DropTarget> {
    state.mark_ready_and_drain()
}

fn main() {
    let mut builder = tauri::Builder::default();

    #[cfg(desktop)]
    {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
            let target_window = app
                .get_webview_window("navigator")
                .or_else(|| app.webview_windows().values().next().cloned());

            if let Some(window) = target_window.as_ref() {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }

            let cwd_opt = if cwd.trim().is_empty() {
                None
            } else {
                Some(cwd.as_str())
            };
            let targets = resolve_cli_targets(&args, cwd_opt);
            if !targets.is_empty() {
                let pending = app.state::<PendingOpenTargets>();
                if pending.enqueue_or_ready(&targets) {
                    if let Some(window) = target_window.as_ref() {
                        let _ = app.emit_to(window.label(), "single-instance-open", &targets);
                    } else {
                        let _ = app.emit("single-instance-open", &targets);
                    }
                }
            }
        }));
    }

    builder
        .manage(WorkspaceWatcher::default())
        .manage(PendingOpenTargets::default())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_dialog::init())
        .on_window_event(|window, event| {
            if matches!(event, tauri::WindowEvent::Destroyed) {
                let state = window.state::<WorkspaceWatcher>();
                state.unwatch_label(window.label());
            }
        })
        .invoke_handler(tauri::generate_handler![
            scan_workspace,
            filter_existing_directories,
            watch_workspace,
            unwatch_workspace,
            read_text_file,
            read_text_file_with_encoding,
            read_binary_file_base64,
            read_workspace_image,
            save_workspace_image,
            copy_image_to_workspace_assets,
            list_workspace_assets,
            write_text_file,
            write_binary_file_base64,
            export_text_file,
            export_binary_file_base64,
            create_workspace_entry,
            rename_workspace_entry,
            delete_workspace_entry,
            search_workspace,
            startup_file,
            startup_targets,
            drain_pending_open_targets,
            resolve_drop_target,
            reveal_in_explorer,
            open_external_url
        ])
        .run(tauri::generate_context!())
        .expect("error while running Folio")
}

#[cfg(test)]
mod capability_tests {
    #[test]
    fn default_capability_allows_window_destroy_for_on_close_requested() {
        let raw = include_str!("../capabilities/default.json");
        let parsed: serde_json::Value =
            serde_json::from_str(raw).expect("valid default capability JSON");
        let perms = parsed["permissions"]
            .as_array()
            .expect("permissions array");
        let has = |name: &str| perms.iter().any(|p| p.as_str() == Some(name));
        assert!(has("core:window:allow-close"), "missing core:window:allow-close");
        assert!(
            has("core:window:allow-destroy"),
            "missing core:window:allow-destroy (required when onCloseRequested is registered)"
        );
        assert!(
            has("core:window:allow-set-always-on-top"),
            "missing core:window:allow-set-always-on-top (required for Always-on-Top toggle)"
        );
    }

    #[test]
    fn updater_uses_silent_quiet_mode_with_current_user_nsis() {
        let raw = include_str!("../tauri.conf.json");
        let parsed: serde_json::Value =
            serde_json::from_str(raw).expect("valid tauri.conf.json");
        assert_eq!(
            parsed["bundle"]["windows"]["nsis"]["installMode"].as_str(),
            Some("currentUser"),
            "NSIS installer must stay currentUser so quiet updates never stall on UAC"
        );
        assert_eq!(
            parsed["plugins"]["updater"]["windows"]["installMode"].as_str(),
            Some("quiet"),
            "Windows updater should run silently without spawning an installer progress dialog"
        );
        let associated_exts: Vec<&str> = parsed["bundle"]["fileAssociations"]
            .as_array()
            .expect("fileAssociations array")
            .iter()
            .flat_map(|item| item["ext"].as_array().into_iter().flatten())
            .filter_map(|ext| ext.as_str())
            .collect();
        for required in ["md", "json", "csv", "txt"] {
            assert!(
                associated_exts.contains(&required),
                "missing file association for .{required}"
            );
        }
        let csp = parsed["app"]["security"]["csp"]
            .as_str()
            .expect("production app.security.csp must be configured");
        assert!(csp.contains("script-src 'self'"), "CSP must lock down script-src");
        assert!(csp.contains("object-src 'none'"), "CSP must disallow object-src");
    }

    #[test]
    fn v0144_pending_open_targets_atomic_queue_and_drain() {
        let pending = super::PendingOpenTargets::default();
        let t1 = super::DropTarget {
            workspace: "D:\\ws".into(),
            file: Some("D:\\ws\\a.md".into()),
        };
        let t2 = super::DropTarget {
            workspace: "D:\\ws".into(),
            file: Some("D:\\ws\\b.md".into()),
        };
        assert!(!pending.enqueue_or_ready(&[t1.clone(), t1.clone(), t2.clone()]));
        let drained = pending.mark_ready_and_drain();
        assert_eq!(drained.len(), 2);
        // After mark_ready_and_drain, subsequent calls report ready=true and do not queue
        assert!(pending.enqueue_or_ready(&[t1]));
        assert!(pending.mark_ready_and_drain().is_empty());
    }
}
