#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod ignore_rules;
mod watcher;
mod workspace;

use tauri::Manager;
use watcher::{unwatch_workspace, watch_workspace, WorkspaceWatcher};
use workspace::{
    create_workspace_entry, delete_workspace_entry, filter_existing_directories, read_text_file,
    rename_workspace_entry, resolve_drop_target, scan_workspace, search_workspace, startup_file,
    write_text_file,
};

fn main() {
    tauri::Builder::default()
        .manage(WorkspaceWatcher::default())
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
            write_text_file,
            create_workspace_entry,
            rename_workspace_entry,
            delete_workspace_entry,
            search_workspace,
            startup_file,
            resolve_drop_target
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
}
