use tauri::{
    command, generate_handler,
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager,
};
use tauri_plugin_autostart::ManagerExt;

// Bing壁纸API响应数据结构
#[derive(serde::Serialize, serde::Deserialize)]
struct BingImage {
    url: String,
    urlbase: String,
    copyright: String,
    copyrightlink: String,
    title: String,
    hsh: String,
    #[serde(rename = "startdate")]
    start_date: String,
    #[serde(rename = "enddate")]
    end_date: String,
}

#[derive(serde::Serialize, serde::Deserialize)]
struct BingWallpaperResponse {
    images: Vec<BingImage>,
}

// 自定义错误类型
#[derive(serde::Serialize, Debug)]
enum WallpaperError {
    NetworkError(String),
    ParseError(String),
    ApiError(String),
    WallpaperError(String),
}

// 获取Bing壁纸的Tauri命令
#[command]
async fn get_bing_wallpaper(idx: u32) -> Result<BingWallpaperResponse, WallpaperError> {
    println!("Fetching Bing wallpaper for index: {}", idx);

    let client = reqwest::Client::new();
    let url = format!(
        "https://bing.com/HPImageArchive.aspx?format=js&idx={}&n=1",
        idx
    );

    match client.get(&url).send().await {
        Ok(response) => {
            if response.status().is_success() {
                match response.json::<BingWallpaperResponse>().await {
                    Ok(mut data) => {
                        // 修改图片URL为完整URL
                        if let Some(image) = data.images.first_mut() {
                            image.url = format!("https://www.bing.com{}", image.url);
                        }
                        Ok(data)
                    }
                    Err(e) => {
                        eprintln!("Failed to parse JSON: {}", e);
                        Err(WallpaperError::ParseError(e.to_string()))
                    }
                }
            } else {
                let status = response.status().to_string();
                eprintln!("API returned error status: {}", status);
                Err(WallpaperError::ApiError(status))
            }
        }
        Err(e) => {
            eprintln!("Network error: {}", e);
            Err(WallpaperError::NetworkError(e.to_string()))
        }
    }
}

// 控制开机自启动的Tauri命令
#[command]
async fn set_autostart(enable: bool, app: AppHandle) -> Result<bool, String> {
    println!("Setting autostart to: {}", enable);
    let autostart_manager = app.autolaunch();

    if enable {
        match autostart_manager.enable() {
            Ok(_) => {
                println!("Autostart enabled");
                Ok(true)
            }
            Err(e) => {
                eprintln!("Failed to enable autostart: {}", e);
                Err(e.to_string())
            }
        }
    } else {
        match autostart_manager.disable() {
            Ok(_) => {
                println!("Autostart disabled");
                Ok(false)
            }
            Err(e) => {
                eprintln!("Failed to disable autostart: {}", e);
                Err(e.to_string())
            }
        }
    }
}

// 检查开机自启动状态的Tauri命令
#[command]
async fn check_autostart(app: AppHandle) -> Result<bool, String> {
    println!("Checking autostart status");
    let autostart_manager = app.autolaunch();

    match autostart_manager.is_enabled() {
        Ok(enabled) => {
            println!("Autostart enabled: {}", enabled);
            Ok(enabled)
        }
        Err(e) => {
            eprintln!("Failed to check autostart status: {}", e);
            Err(e.to_string())
        }
    }
}

// 设置壁纸的Tauri命令
#[command]
async fn set_wallpaper(image_url: String) -> Result<(), WallpaperError> {
    println!("Setting wallpaper from URL: {}", image_url);

    // 下载图片
    let client = reqwest::Client::new();
    match client.get(&image_url).send().await {
        Ok(response) => {
            if response.status().is_success() {
                match response.bytes().await {
                    Ok(bytes) => {
                        // 创建临时目录和文件路径
                        let temp_dir = std::env::temp_dir();
                        let file_path = temp_dir.join("bing_wallpaper.jpg");
                        let file_path_str = file_path.to_str().ok_or_else(|| {
                            WallpaperError::WallpaperError(
                                "Failed to convert path to string".to_string(),
                            )
                        })?;

                        // 将图片内容写入临时文件
                        match std::fs::write(&file_path, bytes) {
                            Ok(()) => {
                                println!("Image downloaded to temp file: {}", file_path_str);

                                // 尝试使用GNOME的gsettings命令设置壁纸（针对GNOME桌面环境）
                                // 注意：我们总是尝试GNOME方法，然后无论结果如何都尝试通用方法
                                // 这样可以确保在各种桌面环境中都能工作
                                let gnome_result = set_gnome_wallpaper(file_path_str).await;

                                // 无论GNOME方法是否成功，都尝试通用方法作为后备
                                match wallpaper::set_from_path(file_path_str) {
                                    Ok(()) => {
                                        println!("Wallpaper set successfully using generic method");
                                        Ok(())
                                    }
                                    Err(e) => {
                                        // 如果通用方法失败，检查GNOME方法是否成功
                                        if gnome_result {
                                            println!(
                                                "Wallpaper set successfully using GNOME gsettings"
                                            );
                                            Ok(())
                                        } else {
                                            eprintln!("Failed to set wallpaper: {}", e);
                                            Err(WallpaperError::WallpaperError(e.to_string()))
                                        }
                                    }
                                }
                            }
                            Err(e) => {
                                eprintln!("Failed to write image to file: {}", e);
                                Err(WallpaperError::WallpaperError(e.to_string()))
                            }
                        }
                    }
                    Err(e) => {
                        eprintln!("Failed to read image bytes: {}", e);
                        Err(WallpaperError::NetworkError(e.to_string()))
                    }
                }
            } else {
                let status = response.status().to_string();
                eprintln!("Failed to download image: {}", status);
                Err(WallpaperError::ApiError(status))
            }
        }
        Err(e) => {
            eprintln!("Network error downloading image: {}", e);
            Err(WallpaperError::NetworkError(e.to_string()))
        }
    }
}

// 使用GNOME的gsettings命令设置壁纸的辅助函数
async fn set_gnome_wallpaper(image_path: &str) -> bool {
    // 对于GNOME，我们需要设置多个键以确保壁纸在深色/浅色模式下都有效
    // 使用元组数组，每个元组包含(schema, key)格式
    let keys = [
        ("org.gnome.desktop.background", "picture-uri"),
        ("org.gnome.desktop.background", "picture-uri-dark"),
        ("org.gnome.desktop.screensaver", "picture-uri"),
        ("org.gnome.desktop.screensaver", "picture-uri-dark"),
    ];

    // 将路径转换为file://格式，并确保正确引用
    let file_uri = format!("'file://{}'", image_path);

    // 至少有一个键设置成功就视为成功
    let mut at_least_one_successful = false;

    // 尝试使用gsettings设置每个键
    for (schema, key) in &keys {
        match std::process::Command::new("gsettings")
            .args(["set", *schema, *key, &file_uri])
            .output()
        {
            Ok(output) => {
                if output.status.success() {
                    println!("Successfully set GNOME setting: {} {}", schema, key);
                    at_least_one_successful = true;
                } else {
                    eprintln!(
                        "Failed to set {} {}: {}",
                        schema,
                        key,
                        String::from_utf8_lossy(&output.stderr)
                    );
                }
            }
            Err(e) => {
                eprintln!("Error executing gsettings for {} {}: {}", schema, key, e);
            }
        }
    }

    at_least_one_successful
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
// 配置应用运行时行为
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            // 当尝试启动第二个实例时，显示第一个实例的窗口
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.center();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec![]),
        ))
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }

            println!("Bing Wallpaper App started");

            // 创建菜单
            let show_i = MenuItem::with_id(app, "show", "显示", true, None::<&str>)?;
            let quit_i = MenuItem::with_id(app, "quit", "退出", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_i, &quit_i])?;

            // 创建托盘图标
            let _tray = TrayIconBuilder::new()
                .icon(app.default_window_icon().unwrap().clone())
                .menu(&menu)
                .show_menu_on_left_click(true)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => {
                        println!("show menu item was clicked");
                        if let Some(window) = app.get_webview_window("main") {
                            let _ = window.unminimize();
                            let _ = window.show();
                            // 设置窗口居中显示
                            let _ = window.center();
                            let _ = window.set_focus();

                            // 发送自定义事件通知前端窗口已显示
                            let _ = app.emit("window-shown", ());
                        }
                    }
                    "quit" => {
                        println!("quit menu item was clicked");
                        app.exit(0);
                    }
                    _ => {
                        println!("menu item {:?} not handled", event.id);
                    }
                })
                .on_tray_icon_event(|tray, event| match event {
                    TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } => {
                        println!("left click pressed and released");
                        let app = tray.app_handle();
                        if let Some(window) = app.get_webview_window("main") {
                            let _ = window.unminimize();
                            let _ = window.show();
                            // 设置窗口居中显示
                            let _ = window.center();
                            let _ = window.set_focus();

                            // 发送自定义事件通知前端窗口已显示
                            let _ = app.emit("window-shown", ());
                        }
                    }
                    _ => {
                        println!("unhandled event {event:?}");
                    }
                })
                .build(app)?;

            // 获取主窗口并设置关闭事件处理
            if let Some(window) = app.get_webview_window("main") {
                // 监听窗口关闭事件，阻止默认行为并隐藏窗口
                let window_clone = window.clone();
                window.on_window_event(move |event| {
                    if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                        println!("Window close requested, hiding instead of closing");
                        // 阻止默认的关闭行为
                        api.prevent_close();
                        // 隐藏窗口而不是关闭
                        let _ = window_clone.hide();
                    }
                });
            }

            Ok(())
        })
        .invoke_handler(generate_handler![
            get_bing_wallpaper,
            set_wallpaper,
            set_autostart,
            check_autostart
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}