use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder};

static HOTKEY_THREAD_ID: Mutex<Option<u32>> = Mutex::new(None);

pub fn toggle_overlay_window(app: &AppHandle, always_on_top: bool) -> Result<bool, String> {
    if let Some(existing) = app.get_webview_window("live-overlay") {
        let visible = existing.is_visible().unwrap_or(false);
        if visible {
            let _ = existing.hide();
            let _ = app.emit("overlay-visibility-changed", false);
            return Ok(false);
        } else {
            let _ = existing.set_always_on_top(always_on_top);
            let _ = existing.show();
            let _ = existing.set_focus();
            let _ = app.emit("overlay-visibility-changed", true);
            return Ok(true);
        }
    }

    WebviewWindowBuilder::new(
        app,
        "live-overlay",
        WebviewUrl::App("index.html?mode=overlay".into()),
    )
    .title("VALET Live Overlay")
    .inner_size(440.0, 560.0)
    .decorations(false)
    .transparent(true)
    .always_on_top(always_on_top)
    .skip_taskbar(true)
    .resizable(true)
    .build()
    .map_err(|e| format!("Failed to open overlay: {}", e))?;

    let _ = app.emit("overlay-visibility-changed", true);
    Ok(true)
}

#[cfg(windows)]
mod win32 {
    use super::*;

    #[repr(C)]
    #[derive(Default)]
    struct Point {
        x: i32,
        y: i32,
    }

    #[repr(C)]
    #[derive(Default)]
    struct Msg {
        hwnd: isize,
        message: u32,
        w_param: usize,
        l_param: isize,
        time: u32,
        pt: Point,
    }

    #[link(name = "user32")]
    unsafe extern "system" {
        fn RegisterHotKey(hwnd: isize, id: i32, fs_modifiers: u32, vk: u32) -> i32;
        fn UnregisterHotKey(hwnd: isize, id: i32) -> i32;
        fn GetMessageW(lp_msg: *mut Msg, hwnd: isize, min: u32, max: u32) -> i32;
        fn PostThreadMessageW(id_thread: u32, msg: u32, w_param: usize, l_param: isize) -> i32;
    }

    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn GetCurrentThreadId() -> u32;
    }

    const WM_HOTKEY: u32 = 0x0312;
    const WM_QUIT: u32 = 0x0012;
    const MOD_ALT: u32 = 0x0001;
    const MOD_CONTROL: u32 = 0x0002;
    const MOD_SHIFT: u32 = 0x0004;
    const MOD_NOREPEAT: u32 = 0x4000;

    fn parse_shortcut(s: &str) -> Result<(u32, u32), String> {
        let mut mods = MOD_NOREPEAT;
        let mut vk: Option<u32> = None;

        for raw in s.split('+') {
            let part = raw.trim().to_uppercase();
            match part.as_str() {
                "ALT" => mods |= MOD_ALT,
                "CTRL" | "CONTROL" => mods |= MOD_CONTROL,
                "SHIFT" => mods |= MOD_SHIFT,
                "" => {}
                "SPACE" => vk = Some(0x20),
                "TAB" => vk = Some(0x09),
                "INSERT" => vk = Some(0x2D),
                "DELETE" => vk = Some(0x2E),
                k if k.len() == 1 => {
                    let ch = k.chars().next().unwrap();
                    if ch.is_ascii_alphanumeric() {
                        vk = Some(ch as u32);
                    }
                }
                k if k.starts_with('F') => {
                    if let Ok(num) = k[1..].parse::<u32>() {
                        if (1..=12).contains(&num) {
                            vk = Some(0x70 + num - 1);
                        }
                    }
                }
                _ => {}
            }
        }

        let key = vk.ok_or_else(|| format!("Invalid shortcut key in '{}'", s))?;
        Ok((mods, key))
    }

    pub fn set_hotkey(app: AppHandle, shortcut: String, enabled: bool) -> Result<(), String> {
        if let Ok(mut guard) = HOTKEY_THREAD_ID.lock() {
            if let Some(tid) = guard.take() {
                unsafe {
                    PostThreadMessageW(tid, WM_QUIT, 0, 0);
                }
            }
        }

        if !enabled {
            return Ok(());
        }

        let (mods, vk) = parse_shortcut(&shortcut)?;
        std::thread::spawn(move || {
            let tid = unsafe { GetCurrentThreadId() };
            if let Ok(mut guard) = HOTKEY_THREAD_ID.lock() {
                *guard = Some(tid);
            }
            let ok = unsafe { RegisterHotKey(0, 1, mods, vk) };
            if ok != 0 {
                let mut msg = Msg::default();
                unsafe {
                    while GetMessageW(&mut msg, 0, 0, 0) > 0 {
                        if msg.message == WM_HOTKEY {
                            let _ = toggle_overlay_window(&app, true);
                        }
                    }
                    UnregisterHotKey(0, 1);
                }
            }
        });
        Ok(())
    }
}

#[cfg(not(windows))]
mod win32 {
    use super::*;
    pub fn set_hotkey(_app: AppHandle, _shortcut: String, _enabled: bool) -> Result<(), String> {
        Ok(())
    }
}

pub fn set_overlay_hotkey(app: AppHandle, shortcut: String, enabled: bool) -> Result<(), String> {
    win32::set_hotkey(app, shortcut, enabled)
}
