// 发布版本在 Windows 上不弹出控制台窗口
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // 前端（Vite 构建产物 dist/）由 Tauri 打包进可执行文件，并在系统 WebView 中运行
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("error while running Christmas Tree");
}
