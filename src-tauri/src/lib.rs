//! WebForge desktop shell: the WebForge renderer in a native Tauri window,
//! with native save/open dialogs for projects, CSV and PNG snapshots.

use base64::{engine::general_purpose::STANDARD, Engine as _};

/// Write UTF-8 text (project JSON or CSV) to a path chosen by the user.
#[tauri::command]
fn save_text(path: String, contents: String) -> Result<(), String> {
    std::fs::write(path, contents).map_err(|e| e.to_string())
}

/// Read a UTF-8 project file.
#[tauri::command]
fn read_text(path: String) -> Result<String, String> {
    std::fs::read_to_string(path).map_err(|e| e.to_string())
}

/// Write a PNG snapshot from the base64 payload returned by `canvas.toDataURL`.
#[tauri::command]
fn save_png(path: String, data_base64: String) -> Result<(), String> {
    let bytes = STANDARD.decode(data_base64).map_err(|e| e.to_string())?;
    std::fs::write(path, bytes).map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![save_text, read_text, save_png])
        .run(tauri::generate_context!())
        .expect("error while running WebForge");
}
