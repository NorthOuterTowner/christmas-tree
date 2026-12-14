// 发布版本在 Windows 上不弹出控制台窗口
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::fs;
use std::io::ErrorKind;
use std::path::PathBuf;
use tauri::Manager;

// 用户设置（音量）文件，内容为 YAML，由前端 src/lib/userSettings.ts 生成和解析，这里只负责读写文本。
// 存放在系统的应用配置目录：Windows 上为 %APPDATA%\com.christmastree.desktop\settings.yaml
// （目录名来自 tauri.conf.json 的 identifier）。重装、升级应用后仍然保留；
// 卸载时勾选"删除应用程序数据"才会一并删除
const SETTINGS_FILE: &str = "settings.yaml";
// 设置文件只有几行，限制大小，避免写入异常的内容
const MAX_SETTINGS_BYTES: usize = 64 * 1024;

fn settings_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    Ok(dir.join(SETTINGS_FILE))
}

// 读取设置文件；文件不存在时返回 None，前端使用默认值
#[tauri::command]
fn load_settings(app: tauri::AppHandle) -> Result<Option<String>, String> {
    let path = settings_path(&app)?;
    match fs::read_to_string(&path) {
        Ok(text) => Ok(Some(text)),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

// 写入设置文件：先写临时文件再替换，写到一半时退出也不会留下损坏的设置文件
#[tauri::command]
fn save_settings(app: tauri::AppHandle, content: String) -> Result<(), String> {
    if content.len() > MAX_SETTINGS_BYTES {
        return Err("settings content is too large".into());
    }
    let path = settings_path(&app)?;
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let tmp = path.with_extension("yaml.tmp");
    fs::write(&tmp, content).map_err(|e| e.to_string())?;
    fs::rename(&tmp, &path).map_err(|e| e.to_string())?;
    Ok(())
}

fn main() {
    // 前端（Vite 构建产物 dist/）由 Tauri 打包进可执行文件，并在系统 WebView 中运行
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![load_settings, save_settings])
        .run(tauri::generate_context!())
        .expect("error while running Christmas Tree");
}
