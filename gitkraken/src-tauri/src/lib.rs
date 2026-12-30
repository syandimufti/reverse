mod commands;
pub mod conflict;
pub mod diff;
mod git;
mod graph;
pub mod patch;
pub mod pull_request;
pub mod rebase;
pub mod repo;
pub mod stash;
pub mod status;
pub mod undo;

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            commands::find_root,
            commands::load_repo,
            commands::commit_details,
            commands::file_diff,
            commands::stage,
            commands::unstage,
            commands::commit,
            commands::create_branch,
            commands::switch_branch,
            commands::track_branch,
            commands::merge,
            commands::abort_merge,
            commands::fetch,
            commands::pull,
            commands::push,
            commands::open_pull_request,
            commands::load_conflict,
            commands::save_conflict,
            commands::take_side,
            commands::mark_resolved,
            commands::save_stash,
            commands::apply_stash,
            commands::pop_stash,
            commands::delete_stash,
            commands::apply_lines,
            commands::plan_rebase,
            commands::start_rebase,
            commands::rebase_onto,
            commands::continue_rebase,
            commands::skip_rebase,
            commands::abort_rebase,
            commands::undo,
        ])
        .run(tauri::generate_context!())
        .expect("failed to start gitgraph");
}
