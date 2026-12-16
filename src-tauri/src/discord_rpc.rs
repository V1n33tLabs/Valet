use serde_json::{json, Value};
use std::fs::OpenOptions;
use std::io::{Read, Write};
use std::sync::Mutex;

const DISCORD_CLIENT_ID: &str = "811469787657928704";

static RPC_CONN: Mutex<Option<std::fs::File>> = Mutex::new(None);

fn write_frame(pipe: &mut std::fs::File, op: u32, payload: &Value) -> Result<(), String> {
    let body = serde_json::to_vec(payload).map_err(|e| e.to_string())?;
    let len = body.len() as u32;
    let mut header = [0u8; 8];
    header[0..4].copy_from_slice(&op.to_le_bytes());
    header[4..8].copy_from_slice(&len.to_le_bytes());
    pipe.write_all(&header).map_err(|e| e.to_string())?;
    pipe.write_all(&body).map_err(|e| e.to_string())?;
    pipe.flush().map_err(|e| e.to_string())?;
    Ok(())
}

fn read_frame(pipe: &mut std::fs::File) -> Result<(u32, Value), String> {
    let mut header = [0u8; 8];
    pipe.read_exact(&mut header).map_err(|e| e.to_string())?;
    let op = u32::from_le_bytes([header[0], header[1], header[2], header[3]]);
    let len = u32::from_le_bytes([header[4], header[5], header[6], header[7]]) as usize;
    if len > 1024 * 1024 {
        return Err("Discord IPC frame too large".to_string());
    }
    let mut buf = vec![0u8; len];
    pipe.read_exact(&mut buf).map_err(|e| e.to_string())?;
    let val: Value = serde_json::from_slice(&buf).unwrap_or(Value::Null);
    Ok((op, val))
}

fn connect_pipe() -> Option<std::fs::File> {
    for i in 0..10 {
        let path = format!(r"\\.\pipe\discord-ipc-{}", i);
        if let Ok(mut file) = OpenOptions::new().read(true).write(true).open(&path) {
            let hs = json!({ "v": 1, "client_id": DISCORD_CLIENT_ID });
            if write_frame(&mut file, 0, &hs).is_ok() {
                if let Ok((op, _)) = read_frame(&mut file) {
                    if op == 1 {
                        return Some(file);
                    }
                }
            }
        }
    }
    None
}

pub fn check_discord_ipc() -> bool {
    let mut guard = match RPC_CONN.lock() {
        Ok(g) => g,
        Err(_) => return false,
    };
    if guard.is_some() {
        return true;
    }
    if let Some(pipe) = connect_pipe() {
        *guard = Some(pipe);
        return true;
    }
    false
}

#[allow(clippy::too_many_arguments)]
pub fn set_discord_presence(
    enabled: bool,
    details: String,
    state: String,
    large_image: Option<String>,
    large_text: Option<String>,
    small_image: Option<String>,
    small_text: Option<String>,
    start_timestamp: Option<u64>,
) -> Result<bool, String> {
    let mut guard = RPC_CONN.lock().map_err(|e| e.to_string())?;

    if !enabled {
        if let Some(mut pipe) = guard.take() {
            let clear_payload = json!({
                "cmd": "SET_ACTIVITY",
                "args": { "pid": std::process::id() },
                "nonce": format!("clear-{}", std::process::id())
            });
            let _ = write_frame(&mut pipe, 1, &clear_payload);
        }
        return Ok(false);
    }

    if guard.is_none() {
        *guard = connect_pipe();
    }

    let pipe = match guard.as_mut() {
        Some(p) => p,
        None => return Ok(false),
    };

    let mut assets = serde_json::Map::new();
    let effective_large = large_image
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| {
            "https://raw.githubusercontent.com/V1n33tLabs/Valet/main/public/valet-icon.png"
                .to_string()
        });
    assets.insert("large_image".to_string(), Value::String(effective_large));
    if let Some(lt) = large_text.filter(|s| !s.is_empty()) {
        assets.insert("large_text".to_string(), Value::String(lt));
    }
    if let Some(si) = small_image.filter(|s| !s.is_empty()) {
        assets.insert("small_image".to_string(), Value::String(si));
    }
    if let Some(st) = small_text.filter(|s| !s.is_empty()) {
        assets.insert("small_text".to_string(), Value::String(st));
    }

    let mut activity = serde_json::Map::new();
    if !details.is_empty() {
        activity.insert("details".to_string(), Value::String(details));
    }
    if !state.is_empty() {
        activity.insert("state".to_string(), Value::String(state));
    }
    if !assets.is_empty() {
        activity.insert("assets".to_string(), Value::Object(assets));
    }
    if let Some(ts) = start_timestamp {
        activity.insert("timestamps".to_string(), json!({ "start": ts }));
    }
    activity.insert(
        "buttons".to_string(),
        json!([{ "label": "Download Valet", "url": "https://github.com/V1n33tLabs/Valet/releases" }]),
    );

    let nonce = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);

    let payload = json!({
        "cmd": "SET_ACTIVITY",
        "args": {
            "pid": std::process::id(),
            "activity": Value::Object(activity)
        },
        "nonce": format!("valet-{}", nonce)
    });

    if write_frame(pipe, 1, &payload).is_err() || read_frame(pipe).is_err() {
        *guard = None;
        return Ok(false);
    }

    Ok(true)
}
