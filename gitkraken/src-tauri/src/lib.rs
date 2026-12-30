pub mod actions;
mod commands;
pub mod conflict;
pub mod create;
pub mod diff;
pub mod discover;
pub mod files;
pub mod git;
mod graph;
pub mod operation;
pub mod patch;
pub mod rebase;
pub mod repo;
pub mod stash;
pub mod status;
pub mod undo;
pub mod web;
pub mod worktree;

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(git::Stopper::default())
        .invoke_handler(tauri::generate_handler![
            commands::commit_details,
            commands::stage,
            commands::unstage,
            commands::commit,
            commands::create_branch,
            commands::switch_branch,
            commands::share_branch,
            commands::force_switch,
            commands::track_branch,
            commands::merge,
            commands::fetch,
            commands::push,
            commands::load_conflict,
            commands::save_conflict,
            commands::take_side,
            commands::apply_lines,
            commands::rebase_onto,
            commands::undo,
            commands::mark_resolved,
            commands::save_stash,
            commands::apply_stash,
            commands::pop_stash,
            commands::delete_stash,
            commands::find_repos,
            commands::clone_repo,
            commands::stop_clone,
            commands::create_repo,
            commands::fast_forward,
            commands::find_root,
            commands::load_repo,
            commands::file_diff,
            commands::pull,
            commands::plan_rebase,
            commands::start_rebase,
            commands::continue_operation,
            commands::skip_operation,
            commands::abort_operation,
            commands::redo,
            commands::revert_hunk,
            commands::checkout_commit,
            commands::cherry_pick,
            commands::revert_commit,
            commands::reset_branch,
            commands::delete_branch,
            commands::delete_remote_branch,
            commands::push_to,
            commands::create_tag,
            commands::delete_tag,
            commands::create_patch,
            commands::create_worktree,
            commands::remove_worktree,
            commands::read_file,
            commands::save_file,
            commands::blame_file,
            commands::file_history,
            commands::list_files,
            commands::branch_link,
            commands::commit_link,
            commands::open_pull_request,
            commands::open_terminal,
            commands::copy_text,
        ])
        .run(tauri::generate_context!())
        .expect("failed to start Cosmo");
}
