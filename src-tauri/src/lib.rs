mod discord_rpc;
mod overlay_hotkey;
mod riot_api;
mod riot_client;

use std::fs;
use std::process::Command;
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder, WindowEvent,
};
use uuid::Uuid;

use riot_api::{
    BattlepassProgress, FetchedAccountData, FetchedLoadoutData, FetchedStoreData, LeaderboardData,
    LiveMatchData, MatchDetailsData, MatchHistoryEntry, PartyData, PlayerLookupResult,
    PlayerQuickStats, RiotChatMessage, RiotFriend,
};
use riot_client::{
    find_riot_client_exe, get_profiles_dir, has_saved_session, kill_riot_processes,
    open_riot_for_fresh_login, restore_profile_session, snapshot_current_session,
};

#[derive(serde::Serialize)]
pub struct CaptureResult {
    #[serde(rename = "profileId")]
    pub profile_id: String,
    pub data: FetchedAccountData,
}

/// Returns the auto-detected Riot Client path, or error message
#[tauri::command]
fn detect_riot_client_path() -> Result<String, String> {
    let path = find_riot_client_exe(None)?;
    Ok(path.to_string_lossy().to_string())
}

/// Returns true if RiotGamesPrivateSettings.yaml has a persisted session
#[tauri::command]
fn check_active_riot_session() -> bool {
    has_saved_session()
}

/// Captures the currently active Riot session.
/// Strategy: Try lockfile first (Riot Client is running), then fall back to saved YAML refresh_token.
#[tauri::command]
async fn capture_current_account(fallback_region: Option<String>) -> Result<CaptureResult, String> {
    let profile_id = Uuid::new_v4().to_string();

    // Snapshot the current RiotGamesPrivateSettings.yaml first (we need this for future launches)
    snapshot_current_session(&profile_id)?;

    // Fetch live Riot account info & Valorant stats
    // We pass the profile_id so it can try refresh_token from YAML,
    // but fetch_full_account_data also falls back to lockfile automatically
    let data = riot_api::fetch_full_account_data(Some(&profile_id), fallback_region.as_deref())
        .await
        .map_err(|e| {
            // Clean up snapshot if auth failed completely
            if let Ok(dir) = get_profiles_dir() {
                let _ = fs::remove_dir_all(dir.join(&profile_id));
            }
            format!("Could not fetch account data: {}. Make sure Riot Client is open and you are signed in.", e)
        })?;

    Ok(CaptureResult { profile_id, data })
}

/// Clears active session and opens Riot Client for signing into a new account
#[tauri::command]
fn open_fresh_riot_login(custom_path: Option<String>) -> Result<(), String> {
    open_riot_for_fresh_login(custom_path.as_deref())
}

/// Refreshes live Valorant stats for a saved account profile
#[tauri::command]
async fn refresh_account_stats(
    profile_id: String,
    fallback_region: Option<String>,
) -> Result<FetchedAccountData, String> {
    riot_api::fetch_full_account_data(Some(&profile_id), fallback_region.as_deref())
        .await
        .map_err(|e| format!("Refresh failed: {}. If Riot Client is running on this account, try again.", e))
}

/// Fetches live Daily Store, Night Market, and Accessories for a saved account profile
#[tauri::command]
async fn fetch_account_store(
    profile_id: String,
    fallback_region: Option<String>,
) -> Result<FetchedStoreData, String> {
    riot_api::fetch_account_store(Some(&profile_id), fallback_region.as_deref())
        .await
        .map_err(|e| format!("Store fetch failed: {}", e))
}

/// Fetches last 5 competitive matches for a saved account profile
#[tauri::command]
async fn fetch_lineups_results(
    map: String,
    result_type: String,
    side: i32,
    abilities: Vec<String>,
    start_results: u32,
    num_results: u32,
) -> Result<serde_json::Value, String> {
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(12))
        .build()
        .map_err(|e| e.to_string())?;
    // The API caps each page at 30 results sorted by score, so newer
    // lineups sit deep in the list. Paginate until num_results are
    // collected (max 10 pages) so latest-only filtering has a real pool.
    let mut all_results: Vec<serde_json::Value> = Vec::new();
    let mut total: serde_json::Value = serde_json::Value::Null;
    let mut offset = start_results;
    for _ in 0..10 {
        if (all_results.len() as u32) >= num_results {
            break;
        }
        let payload = serde_json::json!({
            "map": map,
            "abilities": abilities,
            "start": serde_json::Value::Null,
            "end": serde_json::Value::Null,
            "type": result_type,
            "side": side,
            "num_results": num_results,
            "start_results": offset,
            "user_token": serde_json::Value::Null
        });
        let res = client
            .post("https://lineupsvalorant.com/get_results")
            .json(&payload)
            .send()
            .await
            .map_err(|e| format!("Failed to reach lineups API: {e}"))?;
        let page = res
            .json::<serde_json::Value>()
            .await
            .map_err(|e| format!("Invalid lineups JSON: {e}"))?;
        if total.is_null() {
            total = page["num_results"].clone();
        }
        let batch = page["results"].as_array().cloned().unwrap_or_default();
        let batch_len = batch.len() as u32;
        all_results.extend(batch);
        if batch_len == 0 {
            break;
        }
        offset += batch_len;
        if let Some(t) = total.as_u64() {
            if offset as u64 >= t {
                break;
            }
        }
    }
    all_results.truncate(num_results as usize);
    Ok(serde_json::json!({
        "results": all_results,
        "num_results": total,
    }))
}

#[tauri::command]
async fn fetch_lineup_detail(id: u64, result_type: String) -> Result<serde_json::Value, String> {
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(12))
        .build()
        .map_err(|e| e.to_string())?;
    let (url, payload) = if result_type == "setup" {
        (
            "https://lineupsvalorant.com/get_setup",
            serde_json::json!({ "setup_id": id }),
        )
    } else {
        (
            "https://lineupsvalorant.com/get_lineup",
            serde_json::json!({ "id": id }),
        )
    };
    let res = client
        .post(url)
        .json(&payload)
        .send()
        .await
        .map_err(|e| format!("Failed to fetch lineup detail: {e}"))?;
    res.json::<serde_json::Value>()
        .await
        .map_err(|e| format!("Invalid lineup detail JSON: {e}"))
}

#[tauri::command]
async fn fetch_live_player_loadout(
    profile_id: Option<String>,
    fallback_region: Option<String>,
    target_puuid: String,
) -> Result<riot_api::FetchedLoadoutData, String> {
    riot_api::fetch_live_player_loadout(
        profile_id.as_deref(),
        fallback_region.as_deref(),
        &target_puuid,
    )
    .await
}

#[tauri::command]
async fn fetch_player_scout(
    profile_id: Option<String>,
    fallback_region: Option<String>,
    target_puuid: String,
) -> Result<Vec<riot_api::MatchHistoryEntry>, String> {
    riot_api::fetch_player_scout(
        profile_id.as_deref(),
        fallback_region.as_deref(),
        &target_puuid,
    )
    .await
}

#[tauri::command]
async fn fetch_player_rank_history(
    profile_id: Option<String>,
    fallback_region: Option<String>,
    target_puuid: String,
) -> Result<riot_api::PlayerRankProfile, String> {
    riot_api::fetch_player_rank_history(
        profile_id.as_deref(),
        fallback_region.as_deref(),
        &target_puuid,
    )
    .await
}

#[tauri::command]
async fn fetch_image_data_url(url: String) -> Result<String, String> {
    use base64::Engine;
    let bytes = reqwest::get(&url)
        .await
        .map_err(|e| format!("Failed to fetch image: {e}"))?
        .bytes()
        .await
        .map_err(|e| format!("Failed to read image bytes: {e}"))?;
    let b64 = base64::engine::general_purpose::STANDARD.encode(&bytes);
    Ok(format!("data:image/png;base64,{b64}"))
}

#[tauri::command]
fn save_card_png(filename: String, base64_data: String) -> Result<String, String> {
    use base64::Engine;
    use std::os::windows::process::CommandExt;
    let clean_b64 = base64_data
        .split(',')
        .last()
        .unwrap_or(&base64_data)
        .trim();
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(clean_b64)
        .map_err(|e| format!("Failed to decode PNG: {e}"))?;
    let safe_name = filename.replace(['\\', '/', ':', '*', '?', '"', '<', '>', '|'], "_");
    let ps_script = format!(
        "Add-Type -AssemblyName System.Windows.Forms; $d = New-Object System.Windows.Forms.SaveFileDialog; $d.Filter = 'PNG Image (*.png)|*.png'; $d.FileName = '{}'; if ($d.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {{ Write-Output $d.FileName }}",
        safe_name.replace('\'', "''")
    );
    let out = std::process::Command::new("powershell")
        .args(["-NoProfile", "-STA", "-Command", &ps_script])
        .creation_flags(0x08000000)
        .output()
        .map_err(|e| format!("Failed to open save dialog: {e}"))?;
    let chosen = String::from_utf8_lossy(&out.stdout).trim().to_string();
    if chosen.is_empty() {
        return Ok("Cancelled".to_string());
    }
    let target = std::path::PathBuf::from(&chosen);
    std::fs::write(&target, &bytes).map_err(|e| format!("Failed to write file: {e}"))?;
    Ok(target.to_string_lossy().to_string())
}

#[tauri::command]
async fn fetch_match_history(
    profile_id: String,
    fallback_region: Option<String>,
    start_index: Option<u32>,
    count: Option<u32>,
) -> Result<Vec<MatchHistoryEntry>, String> {
    riot_api::fetch_match_history(
        Some(&profile_id),
        fallback_region.as_deref(),
        start_index,
        count,
    )
    .await
    .map_err(|e| format!("Match history fetch failed: {}", e))
}

/// Fetches live match (pregame / core-game) lobby details for a saved account profile
#[tauri::command]
async fn fetch_live_match(
    profile_id: String,
    fallback_region: Option<String>,
) -> Result<LiveMatchData, String> {
    riot_api::fetch_live_match(Some(&profile_id), fallback_region.as_deref())
        .await
        .map_err(|e| format!("Live match fetch failed: {}", e))
}

/// Fetches equipped weapon skins, player card, and title for a saved account profile
#[tauri::command]
async fn fetch_account_loadout(
    profile_id: String,
    fallback_region: Option<String>,
) -> Result<FetchedLoadoutData, String> {
    riot_api::fetch_account_loadout(Some(&profile_id), fallback_region.as_deref())
        .await
        .map_err(|e| format!("Loadout fetch failed: {}", e))
}

/// Fetches live Riot friends list & presences from the running Riot Client
#[tauri::command]
async fn fetch_riot_friends() -> Result<Vec<RiotFriend>, String> {
    riot_api::fetch_riot_friends().await
}

/// Fetches direct chat messages with a friend from the running Riot Client
#[tauri::command]
async fn fetch_friend_requests() -> Result<Vec<riot_api::RiotFriendRequest>, String> {
    riot_api::fetch_friend_requests().await
}

#[tauri::command]
async fn respond_friend_request(
    puuid: String,
    game_name: String,
    game_tag: String,
    accept: bool,
) -> Result<(), String> {
    riot_api::respond_friend_request(&puuid, &game_name, &game_tag, accept).await
}

#[tauri::command]
async fn fetch_friend_messages(pid: String) -> Result<Vec<RiotChatMessage>, String> {
    riot_api::fetch_friend_messages(&pid).await
}

/// Sends a direct chat message to a friend via the running Riot Client
#[tauri::command]
async fn send_friend_message(pid: String, message: String) -> Result<(), String> {
    riot_api::send_friend_message(&pid, &message).await
}

/// Fetches live VALORANT Lobby & Party state (members, ready, queue, accessibility, pings)
#[tauri::command]
async fn fetch_party_lobby(
    profile_id: String,
    fallback_region: Option<String>,
) -> Result<PartyData, String> {
    riot_api::fetch_party_lobby(Some(&profile_id), fallback_region.as_deref()).await
}

#[tauri::command]
async fn fetch_battlepass(
    profile_id: String,
    fallback_region: Option<String>,
) -> Result<BattlepassProgress, String> {
    riot_api::fetch_battlepass(Some(&profile_id), fallback_region.as_deref()).await
}

#[tauri::command]
async fn fetch_match_details(
    profile_id: String,
    match_id: String,
    fallback_region: Option<String>,
) -> Result<MatchDetailsData, String> {
    riot_api::fetch_match_details(Some(&profile_id), &match_id, fallback_region.as_deref()).await
}

#[tauri::command]
async fn lookup_player_by_riot_id(
    profile_id: String,
    fallback_region: Option<String>,
    game_name: String,
    tag_line: String,
) -> Result<PlayerLookupResult, String> {
    riot_api::lookup_player_by_riot_id(
        Some(&profile_id),
        fallback_region.as_deref(),
        &game_name,
        &tag_line,
    )
    .await
}

#[tauri::command]
async fn fetch_live_player_summary(
    profile_id: Option<String>,
    fallback_region: Option<String>,
    target_puuid: String,
) -> Result<PlayerQuickStats, String> {
    riot_api::fetch_live_player_summary(
        profile_id.as_deref(),
        fallback_region.as_deref(),
        &target_puuid,
    )
    .await
}

#[tauri::command]
async fn fetch_leaderboard(
    profile_id: Option<String>,
    region: String,
    start_index: u32,
    size: u32,
) -> Result<LeaderboardData, String> {
    riot_api::fetch_leaderboard(profile_id.as_deref(), &region, start_index, size).await
}

/// Performs a VALORANT party action (queue, accessibility, start_queue, leave_queue, ready, invite, join_code)
#[tauri::command]
async fn party_action(
    profile_id: String,
    fallback_region: Option<String>,
    action: String,
    value: Option<String>,
) -> Result<(), String> {
    riot_api::party_action(
        Some(&profile_id),
        fallback_region.as_deref(),
        &action,
        value.as_deref(),
    )
    .await
}

/// Swaps the saved Riot session for `profile_id` and launches VALORANT
#[tauri::command]
fn launch_account(profile_id: String, custom_path: Option<String>) -> Result<String, String> {
    // 1. Kill any running Riot Client / VALORANT processes and wait for handles/mutexes to clear
    kill_riot_processes();
    std::thread::sleep(std::time::Duration::from_millis(500));

    // 2. Restore this account's RiotGamesPrivateSettings.yaml
    restore_profile_session(&profile_id)?;

    // 3. Find RiotClientServices.exe
    let riot_client = find_riot_client_exe(custom_path.as_deref())?;

    // 4. Launch directly into VALORANT
    Command::new(&riot_client)
        .args(["--launch-product=valorant", "--launch-patchline=live"])
        .spawn()
        .map_err(|e| format!("Failed to launch Riot Client: {}", e))?;

    // 5. Trigger Play via Riot Client's local product-launcher API once the lockfile is ready
    tauri::async_runtime::spawn(async move {
        if let Ok(lock_path) = riot_client::get_lockfile_path() {
            for _ in 0..30 {
                tokio::time::sleep(std::time::Duration::from_millis(500)).await;
                if lock_path.exists() {
                    tokio::time::sleep(std::time::Duration::from_millis(2000)).await;
                    if let Ok(content) = fs::read_to_string(&lock_path) {
                        let parts: Vec<&str> = content.trim().split(':').collect();
                        if parts.len() >= 4 {
                            let port = parts[2];
                            let password = parts[3];
                            use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
                            let auth = format!("Basic {}", B64.encode(format!("riot:{}", password)));
                            if let Ok(client) = reqwest::Client::builder()
                                .danger_accept_invalid_certs(true)
                                .timeout(std::time::Duration::from_secs(5))
                                .build()
                            {
                                let _ = client
                                    .post(format!(
                                        "https://127.0.0.1:{}/product-launcher/v1/products/valorant/patchlines/live",
                                        port
                                    ))
                                    .header(reqwest::header::AUTHORIZATION, auth)
                                    .send()
                                    .await;
                            }
                        }
                    }
                    break;
                }
            }
        }
    });

    Ok(format!("Launched VALORANT via {}", riot_client.display()))
}

/// Deletes a saved profile folder when removing an account
#[tauri::command]
fn delete_account_profile(profile_id: String) -> Result<(), String> {
    let dir = get_profiles_dir()?.join(profile_id);
    if dir.exists() {
        fs::remove_dir_all(dir).map_err(|e| format!("Failed to delete profile: {}", e))?;
    }
    Ok(())
}

/// Opens an in-app Redeem Code webview window (incognito so accounts never share cookies)
#[tauri::command]
async fn open_redeem_window(app: AppHandle, profile_id: String, account_name: String) -> Result<(), String> {
    let label = format!("redeem-{}", profile_id.replace('-', ""));
    if let Some(existing) = app.get_webview_window(&label) {
        let _ = existing.set_focus();
        return Ok(());
    }

    let url = WebviewUrl::External("https://redeem.riotgames.com/".parse().map_err(|e| format!("{}", e))?);
    WebviewWindowBuilder::new(&app, label, url)
        .title(format!("Redeem Code — {}", account_name))
        .inner_size(960.0, 720.0)
        .center()
        .incognito(true)
        .build()
        .map_err(|e| format!("Failed to open redeem window: {}", e))?;

    Ok(())
}

/// Downloads the new Valet.exe to %TEMP%, verifies it, replaces the current executable in-place, and relaunches
#[tauri::command]
async fn download_and_install_update(
    app: AppHandle,
    url: String,
    expected_sha256: String,
) -> Result<(), String> {
    use sha2::{Digest, Sha256};

    let expected = expected_sha256.trim().to_ascii_lowercase();
    if expected.len() != 64 || !expected.chars().all(|c| c.is_ascii_hexdigit()) {
        return Err("Invalid update checksum. Download it from the releases page.".to_string());
    }

    if !url.starts_with("https://github.com/V1n33tLabs/Valet/releases/download/") {
        return Err("Update URL is not an official Valet release.".to_string());
    }

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(120))
        .build()
        .map_err(|e| e.to_string())?;

    let resp = client
        .get(&url)
        .header("User-Agent", "Valet-Updater")
        .send()
        .await
        .map_err(|e| format!("Download failed: {}", e))?;

    if !resp.status().is_success() {
        return Err(format!("Download returned HTTP {}", resp.status()));
    }

    let bytes = resp
        .bytes()
        .await
        .map_err(|e| format!("Failed to read update bytes: {}", e))?;

    let digest = Sha256::digest(&bytes);
    let mut actual = String::with_capacity(64);
    for b in digest {
        use std::fmt::Write;
        let _ = write!(&mut actual, "{:02x}", b);
    }

    if bytes.len() < 1_000_000
        || bytes.len() > 100_000_000
        || !bytes.starts_with(b"MZ")
        || actual != expected
    {
        return Err("Update file failed verification. Download it from the releases page.".to_string());
    }

    let current_exe = std::env::current_exe()
        .map_err(|e| format!("Could not locate current executable: {}", e))?;
    let current_dir = current_exe
        .parent()
        .ok_or_else(|| "Valet cannot update itself in this folder. Please download the new version from the releases page.".to_string())?;

    let probe_path = current_dir.join(".valet_write_test");
    if fs::write(&probe_path, b"test").is_err() {
        return Err("Valet cannot update itself in this folder. Please download the new version from the releases page.".to_string());
    }
    let _ = fs::remove_file(&probe_path);

    let temp_path = std::env::temp_dir().join("Valet_new.exe");
    fs::write(&temp_path, &bytes)
        .map_err(|e| format!("Failed to write update: {}", e))?;

    let current_str = current_exe.to_string_lossy().trim_start_matches(r"\\?\").to_string();
    let temp_str = temp_path.to_string_lossy().trim_start_matches(r"\\?\").to_string();

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;

        let bat_path = std::env::temp_dir().join("valet_update.bat");
        let bat_content = format!(
            "@echo off\r\nping 127.0.0.1 -n 2 > nul\r\nmove /Y \"{}\" \"{}\"\r\nstart \"\" \"{}\"\r\ndel \"%~f0\"\r\n",
            temp_str,
            current_str,
            current_str
        );
        fs::write(&bat_path, bat_content)
            .map_err(|e| format!("Failed to write updater script: {}", e))?;

        let bat_str = bat_path.to_string_lossy().trim_start_matches(r"\\?\").to_string();
        Command::new("cmd")
            .args(["/C", &bat_str])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| format!("Failed to launch updater: {}", e))?;
    }

    app.exit(0);
    Ok(())
}

#[tauri::command]
async fn check_discord_ipc() -> bool {
    tauri::async_runtime::spawn_blocking(discord_rpc::check_discord_ipc)
        .await
        .unwrap_or(false)
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
async fn set_discord_presence(
    enabled: bool,
    details: String,
    state: String,
    large_image: Option<String>,
    large_text: Option<String>,
    small_image: Option<String>,
    small_text: Option<String>,
    start_timestamp: Option<u64>,
) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || {
        discord_rpc::set_discord_presence(
            enabled,
            details,
            state,
            large_image,
            large_text,
            small_image,
            small_text,
            start_timestamp,
        )
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
fn is_valorant_running() -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        if let Ok(out) = std::process::Command::new("tasklist")
            .args(["/FI", "IMAGENAME eq VALORANT-Win64-Shipping.exe", "/FO", "CSV", "/NH"])
            .creation_flags(0x08000000)
            .output()
        {
            let text = String::from_utf8_lossy(&out.stdout);
            return text.to_ascii_lowercase().contains("valorant-win64-shipping.exe");
        }
    }
    false
}

#[tauri::command]
async fn toggle_live_overlay(app: AppHandle, always_on_top: bool) -> Result<bool, String> {
    overlay_hotkey::toggle_overlay_window(&app, always_on_top)
}

#[tauri::command]
fn set_overlay_hotkey(app: AppHandle, shortcut: String, enabled: bool) -> Result<(), String> {
    overlay_hotkey::set_overlay_hotkey(app, shortcut, enabled)
}

#[tauri::command]
fn set_overlay_always_on_top(app: AppHandle, on_top: bool) -> Result<(), String> {
    if let Some(existing) = app.get_webview_window("live-overlay") {
        existing
            .set_always_on_top(on_top)
            .map_err(|e| format!("Failed to update always-on-top: {}", e))?;
    }
    Ok(())
}

#[tauri::command]
fn close_live_overlay(app: AppHandle) -> Result<(), String> {
    if let Some(existing) = app.get_webview_window("live-overlay") {
        let _ = existing.close();
        let _ = app.emit("overlay-visibility-changed", false);
    }
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.show();
                let _ = w.set_focus();
            }
        }))
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let show_item = MenuItem::with_id(app, "show", "Open Valet", true, None::<&str>)?;
            let quit_item = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
            let tray_menu = Menu::with_items(app, &[&show_item, &quit_item])?;

            let mut tray_builder = TrayIconBuilder::new()
                .menu(&tray_menu)
                .tooltip("Valet")
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => {
                        if let Some(w) = app.get_webview_window("main") {
                            let _ = w.unminimize();
                            let _ = w.show();
                            let _ = w.set_focus();
                        }
                    }
                    "quit" => {
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        let app = tray.app_handle();
                        if let Some(w) = app.get_webview_window("main") {
                            let _ = w.unminimize();
                            let _ = w.show();
                            let _ = w.set_focus();
                        }
                    }
                });

            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }
            let _ = tray_builder.build(app);

            let _ = overlay_hotkey::set_overlay_hotkey(
                app.handle().clone(),
                "Alt+Shift+D".to_string(),
                true,
            );
            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() == "main" {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            detect_riot_client_path,
            check_active_riot_session,
            capture_current_account,
            open_fresh_riot_login,
            refresh_account_stats,
            fetch_account_store,
            fetch_match_history,
            fetch_lineups_results,
            fetch_lineup_detail,
            fetch_image_data_url,
            save_card_png,
            fetch_live_match,
            fetch_live_player_loadout,
            fetch_player_scout,
            fetch_live_player_summary,
            fetch_player_rank_history,
            lookup_player_by_riot_id,
            fetch_account_loadout,
            check_discord_ipc,
            set_discord_presence,
            toggle_live_overlay,
            set_overlay_hotkey,
            set_overlay_always_on_top,
            close_live_overlay,
            is_valorant_running,
            fetch_riot_friends,
            fetch_friend_requests,
            respond_friend_request,
            fetch_friend_messages,
            send_friend_message,
            fetch_party_lobby,
            fetch_leaderboard,
            fetch_match_details,
            fetch_battlepass,
            party_action,
            launch_account,
            delete_account_profile,
            open_redeem_window,
            download_and_install_update,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Valet application");
}
