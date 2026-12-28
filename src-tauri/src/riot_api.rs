use std::fs;
use base64::{engine::general_purpose::STANDARD as BASE64, Engine};
use reqwest::header::{AUTHORIZATION, COOKIE, HeaderMap, HeaderValue, USER_AGENT};
use reqwest::redirect::Policy;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::riot_client::{extract_cookies_from_yaml, get_lockfile_path, load_profile_session};

const CLIENT_PLATFORM: &str = "ew0KCSJwbGF0Zm9ybVR5cGUiOiAiUEMiLA0KCSJwbGF0Zm9ybU9TIjogIldpbmRvd3MiLA0KCSJwbGF0Zm9ybU9TVmVyc2lvbiI6ICIxMC4wLjE5MDQyLjEuMjU2LjY0Yml0IiwNCgkicGxhdGZvcm1DaGlwc2V0IjogIlVua25vd24iDQp9";

// Temporary diagnostic: appends one line per live-match poll to

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct FetchedRank {
    pub tier: String,
    pub division: u32,
    pub rr: u32,
    #[serde(rename = "peakTier")]
    pub peak_tier: Option<String>,
    #[serde(rename = "peakDivision")]
    pub peak_division: Option<u32>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct FetchedAccountData {
    pub puuid: String,
    #[serde(rename = "riotId")]
    pub riot_id: String,
    pub region: String,
    pub shard: String,
    pub level: u32,
    #[serde(rename = "xpProgress")]
    pub xp_progress: f64,
    pub rank: FetchedRank,
    #[serde(rename = "vpBalance")]
    pub vp_balance: u32,
    #[serde(rename = "radianiteBalance")]
    pub radianite_balance: u32,
    #[serde(rename = "kingdomCredits")]
    pub kingdom_credits: u32,
    #[serde(rename = "playerCardUrl")]
    pub player_card_url: Option<String>,
}

#[derive(Clone)]
pub struct RiotTokens {
    access_token: String,
    id_token: Option<String>,
    entitlements_token: String,
    puuid: String,
    riot_id: String,
}

fn tier_id_to_rank(tier_id: u32) -> (String, u32) {
    match tier_id {
        0..=2 => ("Unranked".to_string(), 0),
        3 => ("Iron".to_string(), 1),
        4 => ("Iron".to_string(), 2),
        5 => ("Iron".to_string(), 3),
        6 => ("Bronze".to_string(), 1),
        7 => ("Bronze".to_string(), 2),
        8 => ("Bronze".to_string(), 3),
        9 => ("Silver".to_string(), 1),
        10 => ("Silver".to_string(), 2),
        11 => ("Silver".to_string(), 3),
        12 => ("Gold".to_string(), 1),
        13 => ("Gold".to_string(), 2),
        14 => ("Gold".to_string(), 3),
        15 => ("Platinum".to_string(), 1),
        16 => ("Platinum".to_string(), 2),
        17 => ("Platinum".to_string(), 3),
        18 => ("Diamond".to_string(), 1),
        19 => ("Diamond".to_string(), 2),
        20 => ("Diamond".to_string(), 3),
        21 => ("Ascendant".to_string(), 1),
        22 => ("Ascendant".to_string(), 2),
        23 => ("Ascendant".to_string(), 3),
        24 => ("Immortal".to_string(), 1),
        25 => ("Immortal".to_string(), 2),
        26 => ("Immortal".to_string(), 3),
        27 => ("Radiant".to_string(), 0),
        _ => ("Unranked".to_string(), 0),
    }
}

fn region_to_display(live: &str) -> (String, String) {
    let lower = live.to_lowercase();
    match lower.as_str() {
        "na" => ("NA".to_string(), "na".to_string()),
        "latam" => ("LATAM".to_string(), "na".to_string()),
        "br" => ("BR".to_string(), "na".to_string()),
        "eu" => ("EU".to_string(), "eu".to_string()),
        "ap" => ("AP".to_string(), "ap".to_string()),
        "kr" => ("KR".to_string(), "kr".to_string()),
        "pbe" => ("NA".to_string(), "pbe".to_string()),
        _ => (live.to_uppercase(), lower),
    }
}

/// Get tokens from the running Riot Client local API (lockfile).
/// This is the MOST RELIABLE method — works whenever Riot Client is open and signed in.

/// Pregame enemy roster by match ID, learned from the match chat room.
/// Lets later polls skip local-chat queries while agent picks update.
static PREGAME_ENEMY_CACHE: std::sync::OnceLock<
    tokio::sync::Mutex<std::collections::HashMap<String, Vec<String>>>,
> = std::sync::OnceLock::new();


/// Cached auth tokens. Fetching tokens costs 3 sequential HTTP round trips
/// (refresh exchange -> entitlements -> userinfo) and every command used to
/// pay it. Access tokens live about an hour; cache for 30 minutes.
static TOKEN_CACHE: std::sync::OnceLock<
    tokio::sync::Mutex<std::collections::HashMap<String, (std::time::Instant, RiotTokens)>>,
> = std::sync::OnceLock::new();

async fn cached_tokens(key: &str) -> Option<RiotTokens> {
    let cache = TOKEN_CACHE.get_or_init(|| tokio::sync::Mutex::new(std::collections::HashMap::new()));
    let guard = cache.lock().await;
    guard.get(key).and_then(|(ts, tokens)| {
        if ts.elapsed().as_secs() < 30 * 60 {
            Some(tokens.clone())
        } else {
            None
        }
    })
}

async fn store_tokens(key: String, tokens: &RiotTokens) {
    let cache = TOKEN_CACHE.get_or_init(|| tokio::sync::Mutex::new(std::collections::HashMap::new()));
    let mut guard = cache.lock().await;
    guard.insert(key, (std::time::Instant::now(), tokens.clone()));
}

async fn evict_cached_tokens(key: &str) {
    let cache = TOKEN_CACHE.get_or_init(|| tokio::sync::Mutex::new(std::collections::HashMap::new()));
    let mut guard = cache.lock().await;
    guard.remove(key);
}

pub async fn get_tokens_from_lockfile() -> Result<RiotTokens, String> {
    let lockfile_path = get_lockfile_path()?;
    if !lockfile_path.exists() {
        return Err("Riot Client is not running. Please open Riot Client and sign in.".to_string());
    }

    // Lockfile is locked while Riot is running — read with retry
    let content = read_locked_file(&lockfile_path)?;
    let parts: Vec<&str> = content.trim().split(':').collect();
    if parts.len() < 4 {
        return Err("Invalid lockfile format. Try restarting Riot Client.".to_string());
    }
    let port = parts[2];
    let password = parts[3];
    let cache_key = {
        use std::collections::hash_map::DefaultHasher;
        use std::hash::{Hash, Hasher};
        let mut hasher = DefaultHasher::new();
        port.hash(&mut hasher);
        password.hash(&mut hasher);
        format!("lockfile:{:x}", hasher.finish())
    };
    if let Some(tokens) = cached_tokens(&cache_key).await {
        return Ok(tokens);
    }
    let auth_header = format!("Basic {}", BASE64.encode(format!("riot:{}", password)));

    let client = reqwest::Client::builder()
        .danger_accept_invalid_certs(true)
        .timeout(std::time::Duration::from_secs(10))
        .build()
        .map_err(|e| e.to_string())?;

    // Get access token + entitlements from local Riot Client
    let ent_res: Value = client
        .get(format!("https://127.0.0.1:{}/entitlements/v1/token", port))
        .header(AUTHORIZATION, &auth_header)
        .send()
        .await
        .map_err(|e| format!("Could not reach Riot Client at port {}: {}. Is Riot Client fully loaded?", port, e))?
        .json()
        .await
        .map_err(|e| format!("Failed to parse Riot Client response: {}", e))?;

    let access_token = ent_res["accessToken"]
        .as_str()
        .ok_or_else(|| "Riot Client is open but not signed in yet. Please complete login first.".to_string())?
        .to_string();
    let entitlements_token = ent_res["token"]
        .as_str()
        .ok_or_else(|| "Missing entitlements token from Riot Client.".to_string())?
        .to_string();
    let puuid = ent_res["subject"]
        .as_str()
        .ok_or_else(|| "Missing PUUID from Riot Client.".to_string())?
        .to_string();

    // Get id_token separately for region detection
    let id_token = get_id_token_from_lockfile(&client, &auth_header, port).await.ok();

    // Get Riot ID from userinfo
    let riot_id = fetch_riot_id_from_userinfo(&access_token).await
        .unwrap_or_else(|_| "Unknown#0000".to_string());

    let tokens = RiotTokens {
        access_token,
        id_token,
        entitlements_token,
        puuid,
        riot_id,
    };
    store_tokens(cache_key, &tokens).await;
    Ok(tokens)
}

/// Try to get the id_token from the local Riot Client session endpoint
async fn get_id_token_from_lockfile(
    client: &reqwest::Client,
    auth_header: &str,
    port: &str,
) -> Result<String, String> {
    let resp: Value = client
        .get(format!("https://127.0.0.1:{}/rso-auth/v2/authorizations", port))
        .header(AUTHORIZATION, auth_header)
        .send()
        .await
        .map_err(|e| e.to_string())?
        .json()
        .await
        .map_err(|e| e.to_string())?;

    resp["authorization"]["id_token"]
        .as_str()
        .map(|s| s.to_string())
        .ok_or_else(|| "No id_token in session".to_string())
}

/// Read a file that may be locked, with simple retry
fn read_locked_file(path: &std::path::PathBuf) -> Result<String, String> {
    for _ in 0..5 {
        match fs::read_to_string(path) {
            Ok(s) if !s.is_empty() => return Ok(s),
            _ => std::thread::sleep(std::time::Duration::from_millis(200)),
        }
    }
    fs::read_to_string(path).map_err(|e| format!("Failed to read lockfile: {}", e))
}

/// Get tokens from a saved profile's YAML file using refresh_token exchange.
/// Used when Riot Client is NOT running but we have a saved refresh_token.
pub async fn get_tokens_from_profile(profile_id: &str) -> Result<RiotTokens, String> {
    let cache_key = format!("profile:{}", profile_id);
    if let Some(tokens) = cached_tokens(&cache_key).await {
        return Ok(tokens);
    }
    let tokens = get_tokens_from_profile_uncached(profile_id).await?;
    store_tokens(cache_key, &tokens).await;
    Ok(tokens)
}

async fn get_tokens_from_profile_uncached(profile_id: &str) -> Result<RiotTokens, String> {
    let yaml = load_profile_session(profile_id)?;

    let mut transient_auth_failure = false;
    // Try modern 2026+ refresh_token from psl.authorization.riot-client.refresh_token
    if let Ok(doc) = serde_yaml::from_str::<serde_yaml::Value>(&yaml) {
        if let Some(refresh_token) = doc
            .get("psl")
            .and_then(|v| v.get("authorization"))
            .and_then(|v| v.get("riot-client"))
            .and_then(|v| v.get("refresh_token"))
            .and_then(|v| v.as_str())
        {
            if !refresh_token.is_empty() {
                match exchange_refresh_token(refresh_token).await {
                    Ok(tokens) => return Ok(tokens),
                    Err(e) => {
                        // Log but try cookie fallback. A transient failure
                        // (429/5xx/network) must NOT be reported as an expired
                        // session — that false flag is what users kept seeing.
                        if e.starts_with("TEMPORARY") {
                            transient_auth_failure = true;
                        }
                        eprintln!("Refresh token exchange failed: {}", e);
                    }
                }
            }
        }
    }

    // Fallback: legacy cookie re-auth (pre-2025 Riot Client format)
    if let Some((cookie_header, _)) = extract_cookies_from_yaml(&yaml) {
        match try_cookie_reauth(&cookie_header).await {
            Ok(tokens) => return Ok(tokens),
            Err(e) => {
                // A rate-limited/unreachable cookie re-auth is not an
                // expired session either — same false flag, other door.
                if e.starts_with("TEMPORARY") {
                    transient_auth_failure = true;
                }
                eprintln!("Cookie re-auth failed: {}", e);
            }
        }
    }

    if transient_auth_failure {
        return Err("TEMPORARY: Riot auth was unreachable or rate-limited; retry shortly.".to_string());
    }
    Err("Session expired. Please open Riot Client, sign in, then use 'Import Currently Signed-In Account'.".to_string())
}

async fn exchange_refresh_token(refresh_token: &str) -> Result<RiotTokens, String> {
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|e| e.to_string())?;

    let resp = client
        .post("https://auth.riotgames.com/token")
        .header(USER_AGENT, "RiotClient/99.0.0.2279282.4374337 rso-auth (Windows;10;;Professional, x64)")
        .header("Content-Type", "application/x-www-form-urlencoded")
        .body(format!(
            "grant_type=refresh_token&refresh_token={}&client_id=riot-client&redirect_uri=http%3A%2F%2Flocalhost%2Fredirect",
            urlencoding::encode(refresh_token)
        ))
        .send()
        .await
        .map_err(|e| format!("TEMPORARY: refresh token request failed: {}", e))?;

    let status = resp.status();
    if status.as_u16() == 429 || status.is_server_error() {
        return Err(format!(
            "TEMPORARY: Riot auth returned {} during refresh; retry shortly.",
            status
        ));
    }
    let body = resp
        .text()
        .await
        .map_err(|e| format!("TEMPORARY: failed to read Riot auth response: {}", e))?;
    let json: Value = serde_json::from_str(&body).map_err(|_| {
        format!(
            "TEMPORARY: invalid response from Riot auth server (status {}): {}",
            status,
            &body[..body.len().min(200)]
        )
    })?;

    let access_token = json["access_token"]
        .as_str()
        .ok_or_else(|| {
            if let Some(err) = json["error"].as_str() {
                if err == "invalid_grant" {
                    format!("Riot rejected refresh token: {} (token may be expired)", err)
                } else {
                    format!("TEMPORARY: Riot auth error during refresh: {}", err)
                }
            } else {
                // No error field means Riot didn't actually reject the
                // grant; don't let a bare 401 here flag the card expired.
                format!("TEMPORARY: no access token in response (status {})", status)
            }
        })?
        .to_string();

    let id_token = json["id_token"].as_str().map(|s| s.to_string());

    build_tokens_from_access(access_token, id_token).await
}

async fn try_cookie_reauth(cookie_header: &str) -> Result<RiotTokens, String> {
    let client = reqwest::Client::builder()
        .redirect(Policy::none())
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|e| e.to_string())?;

    let auth_url = "https://auth.riotgames.com/authorize?redirect_uri=https%3A%2F%2Fplayvalorant.com%2Fopt_in&client_id=play-valorant-web-prod&response_type=token%20id_token&nonce=1&scope=account%20openid";

    let resp = client
        .get(auth_url)
        .header(COOKIE, cookie_header)
        .header(USER_AGENT, "RiotClient/99.0.0.2279282.4374337 rso-auth (Windows;10;;Professional, x64)")
        .send()
        .await
        .map_err(|e| format!("TEMPORARY: cookie re-auth request failed: {}", e))?;

    let status = resp.status();
    if status.as_u16() == 429 || status.is_server_error() {
        return Err(format!(
            "TEMPORARY: Riot auth returned {} during cookie re-auth; retry shortly.",
            status
        ));
    }

    let location = resp
        .headers()
        .get("location")
        .and_then(|v| v.to_str().ok())
        .ok_or_else(|| "Session expired (no redirect)".to_string())?;

    let access_token = extract_fragment_param(location, "access_token")
        .ok_or_else(|| "Session expired".to_string())?;
    let id_token = extract_fragment_param(location, "id_token");

    build_tokens_from_access(access_token, id_token).await
}

async fn build_tokens_from_access(
    access_token: String,
    id_token: Option<String>,
) -> Result<RiotTokens, String> {
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|e| e.to_string())?;

    let ent_resp: Value = client
        .post("https://entitlements.auth.riotgames.com/api/token/v1")
        .header(AUTHORIZATION, format!("Bearer {}", access_token))
        .json(&serde_json::json!({}))
        .send()
        .await
        .map_err(|e| format!("TEMPORARY: entitlements request failed: {}", e))?
        .json()
        .await
        .map_err(|e| format!("TEMPORARY: entitlements parse failed: {}", e))?;

    let entitlements_token = ent_resp["entitlements_token"]
        .as_str()
        .ok_or_else(|| "TEMPORARY: failed to obtain entitlements token.".to_string())?
        .to_string();

    let (riot_id, puuid) = fetch_userinfo_with_puuid(&access_token).await?;

    Ok(RiotTokens {
        access_token,
        id_token,
        entitlements_token,
        puuid,
        riot_id,
    })
}

fn extract_fragment_param(url: &str, key: &str) -> Option<String> {
    let fragment = url.split('#').nth(1)?;
    for pair in fragment.split('&') {
        let mut kv = pair.splitn(2, '=');
        if kv.next() == Some(key) {
            return kv.next().map(|s| s.to_string());
        }
    }
    None
}

async fn fetch_riot_id_from_userinfo(access_token: &str) -> Result<String, String> {
    let (riot_id, _) = fetch_userinfo_with_puuid(access_token).await?;
    Ok(riot_id)
}

async fn fetch_userinfo_with_puuid(access_token: &str) -> Result<(String, String), String> {
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|e| e.to_string())?;

    let info: Value = client
        .get("https://auth.riotgames.com/userinfo")
        .header(AUTHORIZATION, format!("Bearer {}", access_token))
        .send()
        .await
        .map_err(|e| format!("TEMPORARY: failed to fetch userinfo: {}", e))?
        .json()
        .await
        .map_err(|e| format!("TEMPORARY: failed to parse userinfo: {}", e))?;

    let puuid = info["sub"]
        .as_str()
        .ok_or_else(|| "TEMPORARY: missing PUUID in userinfo.".to_string())?
        .to_string();
    let game_name = info["acct"]["game_name"].as_str().unwrap_or("Player");
    let tag_line = info["acct"]["tag_line"].as_str().unwrap_or("0000");

    Ok((format!("{}#{}", game_name, tag_line), puuid))
}

async fn fetch_client_version(client: &reqwest::Client) -> String {
    // Cache for an hour: this is called on every live-match poll and the
    // version only changes on patch day.
    static CLIENT_VERSION_CACHE: std::sync::OnceLock<
        tokio::sync::Mutex<Option<(std::time::Instant, String)>>,
    > = std::sync::OnceLock::new();
    let cache = CLIENT_VERSION_CACHE.get_or_init(|| tokio::sync::Mutex::new(None));
    {
        let guard = cache.lock().await;
        if let Some((ts, v)) = guard.as_ref() {
            if ts.elapsed().as_secs() < 3600 {
                return v.clone();
            }
        }
    }
    if let Ok(resp) = client
        .get("https://valorant-api.com/v1/version")
        .timeout(std::time::Duration::from_secs(5))
        .send()
        .await
    {
        if let Ok(json) = resp.json::<Value>().await {
            if let Some(v) = json["data"]["riotClientVersion"].as_str() {
                let version = v.to_string();
                *cache.lock().await = Some((std::time::Instant::now(), version.clone()));
                return version;
            }
        }
    }
    "release-09.10-shipping-10-2954791".to_string()
}

async fn fetch_region_and_shard(
    client: &reqwest::Client,
    access_token: &str,
    id_token: Option<&str>,
    entitlements_token: &str,
    puuid: &str,
    client_version: &str,
    fallback_region: Option<&str>,
) -> (String, String) {
    // Cache the geo result per account for 15 minutes: fetch_live_match polls
    // every few seconds during agent select and region/shard do not change
    // mid-session.
    static REGION_CACHE: std::sync::OnceLock<
        tokio::sync::Mutex<
            std::collections::HashMap<String, (std::time::Instant, (String, String))>,
        >,
    > = std::sync::OnceLock::new();
    let region_cache = REGION_CACHE.get_or_init(|| tokio::sync::Mutex::new(std::collections::HashMap::new()));
    {
        let guard = region_cache.lock().await;
        if let Some((ts, cached)) = guard.get(puuid) {
            if ts.elapsed().as_secs() < 900 {
                return cached.clone();
            }
        }
    }

    // 1. Prefer Riot's VALORANT geo affinity (exact VALORANT shard, unlike JWT `dat.r` which can be the Riot account region like BR1)
    if let Some(idt) = id_token {
        if let Ok(resp) = client
            .put("https://riot-geo.pas.si.riotgames.com/pas/v1/product/valorant")
            .header(AUTHORIZATION, format!("Bearer {}", access_token))
            .json(&serde_json::json!({ "id_token": idt }))
            .timeout(std::time::Duration::from_secs(5))
            .send()
            .await
        {
            if let Ok(json) = resp.json::<Value>().await {
                if let Some(live) = json["affinities"]["live"].as_str() {
                    let result = region_to_display(live);
                    region_cache
                        .lock()
                        .await
                        .insert(puuid.to_string(), (std::time::Instant::now(), result.clone()));
                    return result;
                }
            }
        }
    }

    // 2. Fallback: probe account-xp across shards and pick the shard with actual level/XP progress
    for shard in ["ap", "na", "eu", "kr"] {
        if let Ok(resp) = client
            .get(format!("https://pd.{}.a.pvp.net/account-xp/v1/players/{}", shard, puuid))
            .header(AUTHORIZATION, format!("Bearer {}", access_token))
            .header("X-Riot-Entitlements-JWT", entitlements_token)
            .header("X-Riot-ClientPlatform", CLIENT_PLATFORM)
            .header("X-Riot-ClientVersion", client_version)
            .timeout(std::time::Duration::from_secs(4))
            .send()
            .await
        {
            if let Ok(json) = resp.json::<Value>().await {
                let lvl = json["Progress"]["Level"].as_u64().unwrap_or(0);
                let xp = json["Progress"]["XP"].as_u64().unwrap_or(0);
                if lvl > 1 || xp > 0 {
                    return region_to_display(shard);
                }
            }
        }
    }

    // 3. Last resort: decode JWT `dat.r` only if it matches a known VALORANT shard
    if let Some(payload_b64) = access_token.split('.').nth(1) {
        if let Ok(decoded) = base64::engine::general_purpose::URL_SAFE_NO_PAD.decode(payload_b64) {
            if let Ok(json) = serde_json::from_slice::<Value>(&decoded) {
                if let Some(r) = json["dat"]["r"].as_str() {
                    let norm = r.trim().to_ascii_lowercase();
                    match norm.as_str() {
                        "ap" | "na" | "eu" | "kr" | "latam" | "br" => {
                            return region_to_display(&norm);
                        }
                        _ => {}
                    }
                }
            }
        }
    }

    region_to_display(fallback_region.unwrap_or("ap"))
}

/// Fetches full live account data.
/// Order of token resolution:
/// 1. Lockfile (Riot Client is running) — MOST RELIABLE
/// 2. Profile YAML refresh_token exchange — for offline stats refresh
/// 3. Profile YAML legacy cookie re-auth — last resort
pub async fn fetch_full_account_data(
    profile_id: Option<&str>,
    fallback_region: Option<&str>,
) -> Result<FetchedAccountData, String> {
    let tokens = match profile_id {
        Some(pid) => get_tokens_from_profile(pid).await?,
        None => get_tokens_from_lockfile().await?,
    };

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|e| e.to_string())?;
    let client_version = fetch_client_version(&client).await;
    let (region, shard) = fetch_region_and_shard(
        &client,
        &tokens.access_token,
        tokens.id_token.as_deref(),
        &tokens.entitlements_token,
        &tokens.puuid,
        &client_version,
        fallback_region,
    )
    .await;

    let mut headers = HeaderMap::new();
    headers.insert(
        AUTHORIZATION,
        HeaderValue::from_str(&format!("Bearer {}", tokens.access_token)).map_err(|e| e.to_string())?,
    );
    headers.insert(
        "X-Riot-Entitlements-JWT",
        HeaderValue::from_str(&tokens.entitlements_token).map_err(|e| e.to_string())?,
    );
    headers.insert(
        "X-Riot-ClientPlatform",
        HeaderValue::from_static(CLIENT_PLATFORM),
    );
    headers.insert(
        "X-Riot-ClientVersion",
        HeaderValue::from_str(&client_version).map_err(|e| e.to_string())?,
    );

    let pd_base = format!("https://pd.{}.a.pvp.net", shard);

    // 1. Account Level & XP
    let (mut level, mut xp_progress) = (1u32, 0.0f64);
    if let Ok(resp) = client
        .get(format!("{}/account-xp/v1/players/{}", pd_base, tokens.puuid))
        .headers(headers.clone())
        .send()
        .await
    {
        if let Ok(json) = resp.json::<Value>().await {
            if let Some(lvl) = json["Progress"]["Level"].as_u64() {
                level = lvl as u32;
            }
            if let Some(xp) = json["Progress"]["XP"].as_f64() {
                xp_progress = (xp / 5000.0).clamp(0.0, 1.0);
            }
        }
    }

    // 2. MMR / Competitive Rank & RR
    let mut rank = FetchedRank {
        tier: "Unranked".to_string(),
        division: 0,
        rr: 0,
        peak_tier: None,
        peak_division: None,
    };
    let mut active_season_id: Option<String> = None;
    if let Ok((act_id, _)) = get_season_context(&client, &headers, &pd_base).await {
        active_season_id = act_id;
    }
    if let Ok(resp) = client
        .get(format!("{}/mmr/v1/players/{}", pd_base, tokens.puuid))
        .headers(headers.clone())
        .send()
        .await
    {
        if let Ok(json) = resp.json::<Value>().await {
            let parsed = parse_mmr_ranks(&json, active_season_id.as_deref());
            let (t_name, t_div) = tier_id_to_rank(parsed.current_tier);
            rank.tier = t_name;
            rank.division = t_div;
            rank.rr = parsed.current_rr;

            if parsed.peak_tier >= 3 {
                let (p_name, p_div) = tier_id_to_rank(parsed.peak_tier);
                rank.peak_tier = Some(p_name);
                rank.peak_division = Some(p_div);
            }
        }
    }

    // 3. Wallet (VP, Radianite, Kingdom Credits)
    let (mut vp_balance, mut radianite_balance, mut kingdom_credits) = (0u32, 0u32, 0u32);
    if let Ok(resp) = client
        .get(format!("{}/store/v1/wallet/{}", pd_base, tokens.puuid))
        .headers(headers.clone())
        .send()
        .await
    {
        if let Ok(json) = resp.json::<Value>().await {
            vp_balance = json["Balances"]["85ad13f7-3d1b-5128-9eb2-7cd8ee0b5741"]
                .as_u64()
                .unwrap_or(0) as u32;
            radianite_balance = json["Balances"]["e59aa87c-4cbf-517a-5983-6e81511be9b7"]
                .as_u64()
                .unwrap_or(0) as u32;
            kingdom_credits = json["Balances"]["85ca954a-41f2-ce94-9b45-8ca3dd39a00d"]
                .as_u64()
                .unwrap_or(0) as u32;
        }
    }

    // 4. Player Card & Identity (Check modern v3 first, then v2 fallback)
    let mut player_card_url = None;
    for endpoint in [
        format!("{}/personalization/v3/players/{}/playerloadout", pd_base, tokens.puuid),
        format!("{}/personalization/v2/players/{}/playerloadout", pd_base, tokens.puuid),
    ] {
        if let Ok(resp) = client.get(&endpoint).headers(headers.clone()).send().await {
            if let Ok(json) = resp.json::<Value>().await {
                if let Some(card_id) = json["Identity"]["PlayerCardID"].as_str() {
                    if !card_id.is_empty() && card_id != "00000000-0000-0000-0000-000000000000" {
                        player_card_url = Some(format!(
                            "https://media.valorant-api.com/playercards/{}/smallart.png",
                            card_id
                        ));
                        break;
                    }
                }
            }
        }
    }

    Ok(FetchedAccountData {
        puuid: tokens.puuid,
        riot_id: tokens.riot_id,
        region,
        shard,
        level,
        xp_progress,
        rank,
        vp_balance,
        radianite_balance,
        kingdom_credits,
        player_card_url,
    })
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct StoreOffer {
    pub uuid: String,
    pub cost: u32,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct NightMarketOffer {
    pub uuid: String,
    #[serde(rename = "baseCost")]
    pub base_cost: u32,
    #[serde(rename = "discountCost")]
    pub discount_cost: u32,
    #[serde(rename = "discountPercent")]
    pub discount_percent: u32,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct NightMarketData {
    #[serde(rename = "remainingSeconds")]
    pub remaining_seconds: u64,
    pub offers: Vec<NightMarketOffer>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct AccessoryOffer {
    pub uuid: String,
    #[serde(rename = "itemTypeId")]
    pub item_type_id: String,
    pub cost: u32,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct AccessoryStoreData {
    #[serde(rename = "remainingSeconds")]
    pub remaining_seconds: u64,
    pub offers: Vec<AccessoryOffer>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct BundleItemOffer {
    pub uuid: String,
    #[serde(rename = "itemTypeId")]
    pub item_type_id: String,
    pub cost: u64,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct FeaturedBundleData {
    #[serde(rename = "bundleId")]
    pub bundle_id: String,
    #[serde(rename = "remainingSeconds")]
    pub remaining_seconds: u64,
    pub cost: u64,
    pub items: Vec<BundleItemOffer>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct FetchedStoreData {
    #[serde(rename = "dailyRemainingSeconds")]
    pub daily_remaining_seconds: u64,
    #[serde(rename = "dailyOffers")]
    pub daily_offers: Vec<StoreOffer>,
    #[serde(rename = "featuredBundle")]
    pub featured_bundle: Option<FeaturedBundleData>,
    #[serde(rename = "nightMarket")]
    pub night_market: Option<NightMarketData>,
    pub accessories: Option<AccessoryStoreData>,
}

const VP_CURRENCY_ID: &str = "85ad13f7-3d1b-5128-9eb2-7cd8ee0b5741";
const KC_CURRENCY_ID: &str = "85ca954a-41f2-ce94-9b45-8ca3dd39a00d";

pub async fn fetch_account_store(
    profile_id: Option<&str>,
    fallback_region: Option<&str>,
) -> Result<FetchedStoreData, String> {
    let tokens = match profile_id {
        Some(pid) => get_tokens_from_profile(pid).await?,
        None => get_tokens_from_lockfile().await?,
    };

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|e| e.to_string())?;
    let client_version = fetch_client_version(&client).await;
    let (_region, shard) = fetch_region_and_shard(
        &client,
        &tokens.access_token,
        tokens.id_token.as_deref(),
        &tokens.entitlements_token,
        &tokens.puuid,
        &client_version,
        fallback_region,
    )
    .await;

    let mut headers = HeaderMap::new();
    headers.insert(
        AUTHORIZATION,
        HeaderValue::from_str(&format!("Bearer {}", tokens.access_token)).map_err(|e| e.to_string())?,
    );
    headers.insert(
        "X-Riot-Entitlements-JWT",
        HeaderValue::from_str(&tokens.entitlements_token).map_err(|e| e.to_string())?,
    );
    headers.insert("X-Riot-ClientPlatform", HeaderValue::from_static(CLIENT_PLATFORM));
    headers.insert(
        "X-Riot-ClientVersion",
        HeaderValue::from_str(&client_version).map_err(|e| e.to_string())?,
    );

    let pd_base = format!("https://pd.{}.a.pvp.net", shard);

    // Try modern POST /store/v3/storefront/{puuid} first, then GET /store/v2/storefront/{puuid}
    let mut store_json: Option<Value> = None;
    if let Ok(resp) = client
        .post(format!("{}/store/v3/storefront/{}", pd_base, tokens.puuid))
        .headers(headers.clone())
        .json(&serde_json::json!({}))
        .send()
        .await
    {
        if resp.status().is_success() {
            if let Ok(json) = resp.json::<Value>().await {
                if json.get("SkinsPanelLayout").is_some() {
                    store_json = Some(json);
                }
            }
        }
    }

    if store_json.is_none() {
        if let Ok(resp) = client
            .get(format!("{}/store/v2/storefront/{}", pd_base, tokens.puuid))
            .headers(headers)
            .send()
            .await
        {
            if resp.status().is_success() {
                if let Ok(json) = resp.json::<Value>().await {
                    store_json = Some(json);
                }
            }
        }
    }

    let json = store_json.ok_or_else(|| "Could not fetch store data from Riot.".to_string())?;

    // 1. Daily Store
    let daily_remaining_seconds = json["SkinsPanelLayout"]["SingleItemOffersRemainingDurationInSeconds"]
        .as_u64()
        .unwrap_or(0);

    let mut daily_offers = Vec::new();
    if let Some(offers) = json["SkinsPanelLayout"]["SingleItemStoreOffers"].as_array() {
        for o in offers {
            if let Some(uuid) = o["OfferID"].as_str() {
                let cost = o["Cost"][VP_CURRENCY_ID].as_u64().unwrap_or(0) as u32;
                daily_offers.push(StoreOffer {
                    uuid: uuid.to_string(),
                    cost,
                });
            }
        }
    } else if let Some(ids) = json["SkinsPanelLayout"]["SingleItemOffers"].as_array() {
        for id in ids {
            if let Some(uuid) = id.as_str() {
                daily_offers.push(StoreOffer {
                    uuid: uuid.to_string(),
                    cost: 0,
                });
            }
        }
    }

    // 2. Night Market (BonusStore)
    let night_market = json.get("BonusStore").and_then(|bs| {
        let offers_arr = bs["BonusStoreOffers"].as_array()?;
        if offers_arr.is_empty() {
            return None;
        }
        let rem = bs["BonusStoreRemainingDurationInSeconds"].as_u64().unwrap_or(0);
        let mut offers = Vec::new();
        for o in offers_arr {
            let offer = &o["Offer"];
            if let Some(uuid) = offer["OfferID"].as_str() {
                let base_cost = offer["Cost"][VP_CURRENCY_ID].as_u64().unwrap_or(0) as u32;
                let discount_cost = o["DiscountCosts"][VP_CURRENCY_ID].as_u64().unwrap_or(0) as u32;
                let discount_percent = o["DiscountPercent"].as_u64().unwrap_or(0) as u32;
                offers.push(NightMarketOffer {
                    uuid: uuid.to_string(),
                    base_cost,
                    discount_cost,
                    discount_percent,
                });
            }
        }
        Some(NightMarketData {
            remaining_seconds: rem,
            offers,
        })
    });

    // 3. Accessories Store (AccessoryStore)
    let accessories = json.get("AccessoryStore").and_then(|acc| {
        let offers_arr = acc["AccessoryStoreOffers"].as_array()?;
        if offers_arr.is_empty() {
            return None;
        }
        let rem = acc["AccessoryStoreRemainingDurationInSeconds"].as_u64().unwrap_or(0);
        let mut offers = Vec::new();
        for o in offers_arr {
            let offer = &o["Offer"];
            let cost = offer["Cost"][KC_CURRENCY_ID].as_u64().unwrap_or(0) as u32;
            if let Some(rewards) = offer["Rewards"].as_array() {
                if let Some(first) = rewards.first() {
                    if let (Some(uuid), Some(item_type_id)) = (
                        first["ItemID"].as_str(),
                        first["ItemTypeID"].as_str(),
                    ) {
                        offers.push(AccessoryOffer {
                            uuid: uuid.to_string(),
                            item_type_id: item_type_id.to_string(),
                            cost,
                        });
                    }
                }
            }
        }
        Some(AccessoryStoreData {
            remaining_seconds: rem,
            offers,
        })
    });

    let featured_bundle = json["FeaturedBundle"]["Bundle"]
        .as_object()
        .and_then(|b| {
            let bundle_id = b.get("DataAssetID")?.as_str()?.to_string();
            let remaining_seconds = b
                .get("DurationRemainingInSeconds")
                .and_then(|v| v.as_u64())
                .unwrap_or(0);
            let cost = b
                .get("TotalDiscountedCost")
                .and_then(|c| c.get(VP_CURRENCY_ID))
                .and_then(|v| v.as_u64())
                .unwrap_or(0);
            let mut items = Vec::new();
            if let Some(arr) = b.get("Items").and_then(|v| v.as_array()) {
                for it in arr {
                    if let (Some(uuid), Some(type_id)) = (
                        it["Item"]["ItemID"].as_str(),
                        it["Item"]["ItemTypeID"].as_str(),
                    ) {
                        let item_cost = it["DiscountedPrice"].as_u64().unwrap_or(0);
                        items.push(BundleItemOffer {
                            uuid: uuid.to_string(),
                            item_type_id: type_id.to_string(),
                            cost: item_cost,
                        });
                    }
                }
            }
            Some(FeaturedBundleData {
                bundle_id,
                remaining_seconds,
                cost,
                items,
            })
        });

    Ok(FetchedStoreData {
        daily_remaining_seconds,
        daily_offers,
        featured_bundle,
        night_market,
        accessories,
    })
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct MatchHistoryEntry {
    #[serde(rename = "matchId")]
    pub match_id: String,
    #[serde(rename = "mapId")]
    pub map_id: String,
    pub queue: String,
    #[serde(rename = "isRanked")]
    pub is_ranked: bool,
    #[serde(rename = "agentId")]
    pub agent_id: Option<String>,
    pub kills: u32,
    pub deaths: u32,
    pub assists: u32,
    #[serde(rename = "teamScore")]
    pub team_score: u32,
    #[serde(rename = "enemyScore")]
    pub enemy_score: u32,
    pub won: bool,
    #[serde(rename = "rrChange")]
    pub rr_change: i32,
    #[serde(rename = "startTimeMs")]
    pub start_time_ms: u64,
}

pub async fn fetch_match_history(
    profile_id: Option<&str>,
    fallback_region: Option<&str>,
    start_index: Option<u32>,
    count: Option<u32>,
) -> Result<Vec<MatchHistoryEntry>, String> {
    fetch_match_history_for_puuid(profile_id, fallback_region, None, start_index, count).await
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PlayerLookupResult {
    pub puuid: String,
    #[serde(rename = "gameName")]
    pub game_name: String,
    #[serde(rename = "tagLine")]
    pub tag_line: String,
}

pub async fn lookup_player_by_riot_id(
    profile_id: Option<&str>,
    fallback_region: Option<&str>,
    game_name: &str,
    tag_line: &str,
) -> Result<PlayerLookupResult, String> {
    let gn = game_name.trim();
    let tl = tag_line.trim().trim_start_matches('#');
    if gn.is_empty() || tl.is_empty() {
        return Err("Enter a full Riot ID in Name#Tag format.".to_string());
    }

    let (client, tokens, _headers, _glz_base, _pd_base) =
        build_glz_context(profile_id, fallback_region).await?;

    let enc_name = urlencoding::encode(gn);
    let enc_tag = urlencoding::encode(tl);

    // 1. Primary: Riot Account Aliases API using user's Riot access token
    let alias_url = format!(
        "https://api.account.riotgames.com/aliases/v1/aliases?gameName={}&tagLine={}",
        enc_name, enc_tag
    );
    if let Ok(resp) = client
        .get(&alias_url)
        .header("Authorization", format!("Bearer {}", tokens.access_token))
        .header("Accept", "application/json")
        .send()
        .await
    {
        if resp.status().is_success() {
            if let Ok(json) = resp.json::<Value>().await {
                let entry = if let Some(arr) = json.as_array() {
                    arr.first()
                } else if json.get("puuid").is_some() {
                    Some(&json)
                } else {
                    None
                };
                if let Some(item) = entry {
                    if let Some(puuid) = item["puuid"].as_str().filter(|s| !s.is_empty()) {
                        return Ok(PlayerLookupResult {
                            puuid: puuid.to_string(),
                            game_name: item["gameName"]
                                .as_str()
                                .unwrap_or(gn)
                                .to_string(),
                            tag_line: item["tagLine"]
                                .as_str()
                                .unwrap_or(tl)
                                .to_string(),
                        });
                    }
                }
            }
        }
    }

    // 2. Fallback: HenrikDev public account lookup
    let henrik_url = format!(
        "https://api.henrikdev.xyz/valorant/v1/account/{}/{}",
        enc_name, enc_tag
    );
    if let Ok(resp) = client.get(&henrik_url).send().await {
        if resp.status().is_success() {
            if let Ok(json) = resp.json::<Value>().await {
                if let Some(puuid) = json["data"]["puuid"].as_str().filter(|s| !s.is_empty()) {
                    return Ok(PlayerLookupResult {
                        puuid: puuid.to_string(),
                        game_name: json["data"]["name"].as_str().unwrap_or(gn).to_string(),
                        tag_line: json["data"]["tag"].as_str().unwrap_or(tl).to_string(),
                    });
                }
            }
        }
    }

    Err(format!(
        "Could not find player {}#{}. Check the Riot ID and try again.",
        gn, tl
    ))
}

pub async fn fetch_player_scout(
    profile_id: Option<&str>,
    fallback_region: Option<&str>,
    target_puuid: &str,
) -> Result<Vec<MatchHistoryEntry>, String> {
    fetch_match_history_for_puuid(profile_id, fallback_region, Some(target_puuid), Some(0), Some(15)).await
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PlayerQuickStats {
    pub kd: String,
    pub ps: u32,
    #[serde(rename = "hsPct")]
    pub hs_pct: u32,
    #[serde(rename = "wrPct")]
    pub wr_pct: u32,
    pub games: u32,
}

pub async fn fetch_live_player_summary(
    profile_id: Option<&str>,
    fallback_region: Option<&str>,
    target_puuid: &str,
) -> Result<PlayerQuickStats, String> {
    static QUICK_STATS_CACHE: std::sync::OnceLock<
        tokio::sync::Mutex<std::collections::HashMap<String, (std::time::Instant, PlayerQuickStats)>>,
    > = std::sync::OnceLock::new();
    let cache = QUICK_STATS_CACHE.get_or_init(|| tokio::sync::Mutex::new(std::collections::HashMap::new()));
    {
        let guard = cache.lock().await;
        if let Some((ts, st)) = guard.get(target_puuid) {
            if ts.elapsed().as_secs() < 180 {
                return Ok(st.clone());
            }
        }
    }

    let (client, _tokens, headers, _glz_base, pd_base) =
        build_glz_context(profile_id, fallback_region).await?;

    let hist_resp = client
        .get(format!(
            "{}/match-history/v1/history/{}?startIndex=0&endIndex=5",
            pd_base, target_puuid
        ))
        .headers(headers.clone())
        .timeout(std::time::Duration::from_secs(5))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    let hist_json: Value = hist_resp.json().await.map_err(|e| e.to_string())?;
    let match_ids: Vec<String> = hist_json["History"]
        .as_array()
        .map(|arr| {
            arr.iter()
                .filter_map(|x| x["MatchID"].as_str().map(|s| s.to_string()))
                .collect()
        })
        .unwrap_or_default();

    if match_ids.is_empty() {
        return Ok(PlayerQuickStats {
            kd: "0.00".to_string(),
            ps: 0,
            hs_pct: 0,
            wr_pct: 0,
            games: 0,
        });
    }

    let mut handles = Vec::with_capacity(match_ids.len());
    for mid in match_ids {
        let c = client.clone();
        let h = headers.clone();
        let pd = pd_base.clone();
        let tpuuid = target_puuid.to_string();
        handles.push(tokio::spawn(async move {
            let resp = c
                .get(format!("{}/match-details/v1/matches/{}", pd, mid))
                .headers(h)
                .timeout(std::time::Duration::from_secs(5))
                .send()
                .await
                .ok()?;
            let md: Value = resp.json().await.ok()?;
            let players = md["players"].as_array()?;
            let me = players.iter().find(|p| p["subject"].as_str() == Some(&tpuuid))?;
            let my_team = me["teamId"].as_str().unwrap_or("");
            let k = me["stats"]["kills"].as_u64().unwrap_or(0) as u32;
            let d = me["stats"]["deaths"].as_u64().unwrap_or(0) as u32;
            let score = me["stats"]["score"].as_u64().unwrap_or(0) as u32;
            let rounds = me["stats"]["roundsPlayed"].as_u64().unwrap_or(1).max(1) as u32;
            let won = md["teams"]
                .as_array()
                .and_then(|ts| ts.iter().find(|t| t["teamId"].as_str() == Some(my_team)))
                .and_then(|t| t["won"].as_bool())
                .unwrap_or(false);

            let mut hs = 0u32;
            let mut bs = 0u32;
            let mut ls = 0u32;
            if let Some(rr_arr) = md["roundResults"].as_array() {
                for r in rr_arr {
                    if let Some(pstats) = r["playerStats"].as_array() {
                        if let Some(ps) = pstats.iter().find(|p| p["subject"].as_str() == Some(&tpuuid)) {
                            if let Some(dmg_arr) = ps["damage"].as_array() {
                                for dmg in dmg_arr {
                                    hs += dmg["headshots"].as_u64().unwrap_or(0) as u32;
                                    bs += dmg["bodyshots"].as_u64().unwrap_or(0) as u32;
                                    ls += dmg["legshots"].as_u64().unwrap_or(0) as u32;
                                }
                            }
                        }
                    }
                }
            }
            Some((k, d, score / rounds, hs, bs + ls, won))
        }));
    }

    let mut total_k = 0u32;
    let mut total_d = 0u32;
    let mut total_acs = 0u32;
    let mut total_hs = 0u32;
    let mut total_non_hs = 0u32;
    let mut wins = 0u32;
    let mut games = 0u32;

    for h in handles {
        if let Ok(Some((k, d, acs, hs, non_hs, won))) = h.await {
            total_k += k;
            total_d += d;
            total_acs += acs;
            total_hs += hs;
            total_non_hs += non_hs;
            if won {
                wins += 1;
            }
            games += 1;
        }
    }

    let kd = if total_d > 0 {
        format!("{:.2}", total_k as f64 / total_d as f64)
    } else {
        format!("{:.2}", total_k as f64)
    };
    let ps = if games > 0 { total_acs / games } else { 0 };
    let total_hits = total_hs + total_non_hs;
    let hs_pct = if total_hits > 0 {
        ((total_hs as f64 / total_hits as f64) * 100.0).round() as u32
    } else {
        0
    };
    let wr_pct = if games > 0 {
        ((wins as f64 / games as f64) * 100.0).round() as u32
    } else {
        0
    };

    let result = PlayerQuickStats {
        kd,
        ps,
        hs_pct,
        wr_pct,
        games,
    };
    if games > 0 {
        let mut guard = cache.lock().await;
        guard.insert(
            target_puuid.to_string(),
            (std::time::Instant::now(), result.clone()),
        );
    }
    Ok(result)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PlayerSeasonRank {
    #[serde(rename = "seasonId")]
    pub season_id: String,
    #[serde(rename = "seasonName")]
    pub season_name: String,
    #[serde(rename = "rankTier")]
    pub rank_tier: u32,
    #[serde(rename = "tierName")]
    pub tier_name: String,
    pub rr: u32,
    pub wins: u32,
    pub games: u32,
    #[serde(rename = "isPeak")]
    pub is_peak: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PlayerRankProfile {
    #[serde(rename = "currentTier")]
    pub current_tier: u32,
    #[serde(rename = "currentTierName")]
    pub current_tier_name: String,
    #[serde(rename = "currentRr")]
    pub current_rr: u32,
    #[serde(rename = "peakTier")]
    pub peak_tier: u32,
    #[serde(rename = "peakTierName")]
    pub peak_tier_name: String,
    #[serde(rename = "peakRr")]
    pub peak_rr: u32,
    #[serde(rename = "peakSeasonName")]
    pub peak_season_name: String,
    pub seasons: Vec<PlayerSeasonRank>,
}

fn tier_num_to_label(tier: u32) -> String {
    match tier {
        0..=2 => "Unranked".to_string(),
        3..=5 => format!("Iron {}", tier - 2),
        6..=8 => format!("Bronze {}", tier - 5),
        9..=11 => format!("Silver {}", tier - 8),
        12..=14 => format!("Gold {}", tier - 11),
        15..=17 => format!("Platinum {}", tier - 14),
        18..=20 => format!("Diamond {}", tier - 17),
        21..=23 => format!("Ascendant {}", tier - 20),
        24..=26 => format!("Immortal {}", tier - 23),
        27 => "Radiant".to_string(),
        _ => "Unranked".to_string(),
    }
}

#[derive(Debug, Clone)]
struct ParsedMmrRanks {
    current_tier: u32,
    current_rr: u32,
    peak_tier: u32,
    peak_rr: u32,
    peak_season_id: Option<String>,
}

async fn get_season_context(
    client: &reqwest::Client,
    headers: &reqwest::header::HeaderMap,
    pd_base: &str,
) -> Result<(Option<String>, std::collections::HashMap<String, (String, String)>), String> {
    static SEASON_CTX_CACHE: std::sync::OnceLock<
        tokio::sync::Mutex<
            Option<(
                std::time::Instant,
                Option<String>,
                std::collections::HashMap<String, (String, String)>,
            )>,
        >,
    > = std::sync::OnceLock::new();
    let cache = SEASON_CTX_CACHE.get_or_init(|| tokio::sync::Mutex::new(None));
    {
        let guard = cache.lock().await;
        if let Some((ts, act_id, meta)) = guard.as_ref() {
            if ts.elapsed().as_secs() < 1800 && !meta.is_empty() {
                return Ok((act_id.clone(), meta.clone()));
            }
        }
    }

    let mut active_act_id: Option<String> = None;
    let shared_base = pd_base.replace("https://pd.", "https://shared.");
    if let Ok(c_resp) = client
        .get(format!("{}/content-service/v3/content", shared_base))
        .headers(headers.clone())
        .timeout(std::time::Duration::from_secs(5))
        .send()
        .await
    {
        if let Ok(c_json) = c_resp.json::<Value>().await {
            if let Some(seasons) = c_json["Seasons"].as_array() {
                for s in seasons {
                    if s["Type"].as_str() == Some("act") && s["IsActive"].as_bool() == Some(true) {
                        if let Some(id) = s["ID"].as_str() {
                            active_act_id = Some(id.to_string());
                            break;
                        }
                    }
                }
            }
        }
    }

    let mut season_meta = std::collections::HashMap::<String, (String, String)>::new();
    if let Ok(s_resp) = client
        .get("https://valorant-api.com/v1/seasons")
        .timeout(std::time::Duration::from_secs(6))
        .send()
        .await
    {
        if let Ok(s_json) = s_resp.json::<Value>().await {
            if let Some(arr) = s_json["data"].as_array() {
                let ep_names: std::collections::HashMap<String, String> = arr
                    .iter()
                    .filter(|s| s["type"].as_str() != Some("EAresSeasonType::Act"))
                    .filter_map(|s| {
                        Some((
                            s["uuid"].as_str()?.to_string(),
                            s["displayName"].as_str()?.to_string(),
                        ))
                    })
                    .collect();
                for s in arr {
                    if let Some(uuid) = s["uuid"].as_str() {
                        let act_name = s["displayName"].as_str().unwrap_or("Act").to_string();
                        let ep_name = s["parentUuid"]
                            .as_str()
                            .and_then(|pu| ep_names.get(pu))
                            .cloned();
                        let full = match ep_name {
                            Some(ep) if !ep.is_empty() => format!("{} • {}", ep, act_name),
                            _ => act_name,
                        };
                        let start = s["startTime"].as_str().unwrap_or("").to_string();
                        season_meta.insert(uuid.to_string(), (full, start));
                    }
                }
            }
        }
    }

    if active_act_id.is_some() || !season_meta.is_empty() {
        let mut guard = cache.lock().await;
        *guard = Some((std::time::Instant::now(), active_act_id.clone(), season_meta.clone()));
    }

    Ok((active_act_id, season_meta))
}

fn season_peak_tier_from_info(info: &Value) -> u32 {
    let end_tier = info["CompetitiveTier"].as_u64().unwrap_or(0) as u32;
    let mut max_wins_tier = 0u32;
    if let Some(wbt) = info["WinsByTier"].as_object() {
        for (tier_key, count_val) in wbt {
            if count_val.as_u64().unwrap_or(0) > 0 {
                if let Ok(t) = tier_key.parse::<u32>() {
                    if t >= 3 && t > max_wins_tier {
                        max_wins_tier = t;
                    }
                }
            }
        }
    }
    max_wins_tier.max(if end_tier >= 3 { end_tier } else { 0 })
}

fn parse_mmr_ranks(mmr_json: &Value, active_season_id: Option<&str>) -> ParsedMmrRanks {
    let seasonal = mmr_json["QueueSkills"]["competitive"]["SeasonalInfoBySeasonID"].as_object();

    let mut current_tier = 0u32;
    let mut current_rr = 0u32;

    if let Some(act_id) = active_season_id {
        if let Some(info) = seasonal.and_then(|m| m.get(act_id)) {
            let tier = info["CompetitiveTier"].as_u64().unwrap_or(0) as u32;
            if tier >= 3 {
                current_tier = tier;
                current_rr = info["RankedRating"].as_u64().unwrap_or(0) as u32;
            }
        }
        let latest_upd = &mmr_json["LatestCompetitiveUpdate"];
        if latest_upd["SeasonID"].as_str() == Some(act_id) {
            if let Some(t) = latest_upd["TierAfterUpdate"].as_u64() {
                if t >= 3 {
                    current_tier = t as u32;
                    current_rr = latest_upd["RankedRatingAfterUpdate"]
                        .as_u64()
                        .unwrap_or(current_rr as u64) as u32;
                }
            }
        }
    } else {
        let latest_upd = &mmr_json["LatestCompetitiveUpdate"];
        if let Some(t) = latest_upd["TierAfterUpdate"].as_u64() {
            if t >= 3 {
                current_tier = t as u32;
                current_rr = latest_upd["RankedRatingAfterUpdate"].as_u64().unwrap_or(0) as u32;
            }
        }
    }

    let mut peak_tier = 0u32;
    let mut peak_rr = 0u32;
    let mut peak_season_id: Option<String> = None;

    if let Some(comp) = seasonal {
        for (sid, info) in comp {
            let s_peak = season_peak_tier_from_info(info);
            if s_peak < 3 {
                continue;
            }
            let end_tier = info["CompetitiveTier"].as_u64().unwrap_or(0) as u32;
            let rr = if s_peak == end_tier {
                info["RankedRating"].as_u64().unwrap_or(0) as u32
            } else {
                0
            };
            if (s_peak, rr) > (peak_tier, peak_rr) {
                peak_tier = s_peak;
                peak_rr = rr;
                peak_season_id = Some(sid.clone());
            }
        }
    }

    ParsedMmrRanks {
        current_tier,
        current_rr,
        peak_tier,
        peak_rr,
        peak_season_id,
    }
}

pub async fn fetch_player_rank_history(
    profile_id: Option<&str>,
    fallback_region: Option<&str>,
    target_puuid: &str,
) -> Result<PlayerRankProfile, String> {
    let (client, _tokens, headers, _glz_base, pd_base) =
        build_glz_context(profile_id, fallback_region).await?;

    let (active_season_id, season_meta) = get_season_context(&client, &headers, &pd_base).await?;

    let mmr_url = format!("{}/mmr/v1/players/{}", pd_base, target_puuid);
    let mmr_json: Value = client
        .get(&mmr_url)
        .headers(headers)
        .send()
        .await
        .map_err(|e| format!("Failed to fetch MMR: {}", e))?
        .json()
        .await
        .map_err(|e| format!("Invalid MMR JSON: {}", e))?;

    let parsed = parse_mmr_ranks(&mmr_json, active_season_id.as_deref());

    let mut rows: Vec<(String, PlayerSeasonRank)> = Vec::new();
    if let Some(seasonal) = mmr_json["QueueSkills"]["competitive"]["SeasonalInfoBySeasonID"].as_object() {
        for (sid, info) in seasonal {
            let s_peak = season_peak_tier_from_info(info);
            let end_tier = info["CompetitiveTier"].as_u64().unwrap_or(0) as u32;
            let games = info["NumberOfGames"].as_u64().unwrap_or(0) as u32;
            let wins = info["NumberOfWins"].as_u64().unwrap_or(0) as u32;
            let act_rank = info["Rank"].as_u64().unwrap_or(0) as u32;
            let is_current = active_season_id.as_deref() == Some(sid.as_str());

            if s_peak < 3 {
                continue;
            }
            // Past seasons only count in Rank History if the player earned an Act Rank (9+ wins / Rank > 0)
            if !is_current && wins < 9 && act_rank == 0 {
                continue;
            }
            if is_current && end_tier < 3 {
                continue;
            }

            let rr = if s_peak == end_tier {
                info["RankedRating"].as_u64().unwrap_or(0) as u32
            } else {
                0
            };
            let (sname, stime) = season_meta
                .get(sid)
                .cloned()
                .unwrap_or_else(|| ("Competitive Act".to_string(), String::new()));
            rows.push((
                stime,
                PlayerSeasonRank {
                    season_id: sid.clone(),
                    season_name: sname,
                    rank_tier: s_peak,
                    tier_name: tier_num_to_label(s_peak),
                    rr,
                    wins,
                    games,
                    is_peak: false,
                },
            ));
        }
    }

    rows.sort_by(|a, b| b.0.cmp(&a.0));
    let mut seasons: Vec<PlayerSeasonRank> = rows.into_iter().map(|(_, r)| r).collect();

    let mut peak_idx: Option<usize> = None;
    for (i, s) in seasons.iter().enumerate() {
        match peak_idx {
            None => peak_idx = Some(i),
            Some(pi) => {
                if (s.rank_tier, s.rr) > (seasons[pi].rank_tier, seasons[pi].rr) {
                    peak_idx = Some(i);
                }
            }
        }
    }
    if let Some(pi) = peak_idx {
        seasons[pi].is_peak = true;
    }

    let peak_s = peak_idx.and_then(|pi| seasons.get(pi));
    let peak_tier = peak_s.map(|s| s.rank_tier).unwrap_or(parsed.peak_tier);
    let peak_rr = peak_s.map(|s| s.rr).unwrap_or(parsed.peak_rr);
    let peak_season_name = peak_s
        .map(|s| s.season_name.clone())
        .or_else(|| {
            parsed
                .peak_season_id
                .as_ref()
                .and_then(|id| season_meta.get(id).map(|(n, _)| n.clone()))
        })
        .unwrap_or_default();

    Ok(PlayerRankProfile {
        current_tier: parsed.current_tier,
        current_tier_name: tier_num_to_label(parsed.current_tier),
        current_rr: parsed.current_rr,
        peak_tier,
        peak_tier_name: tier_num_to_label(peak_tier),
        peak_rr,
        peak_season_name,
        seasons,
    })
}

async fn fetch_match_history_for_puuid(
    profile_id: Option<&str>,
    fallback_region: Option<&str>,
    target_puuid: Option<&str>,
    start_index: Option<u32>,
    count: Option<u32>,
) -> Result<Vec<MatchHistoryEntry>, String> {
    let start = start_index.unwrap_or(0);
    let end = start + count.unwrap_or(8);
    let tokens = match profile_id {
        Some(pid) => get_tokens_from_profile(pid).await?,
        None => get_tokens_from_lockfile().await?,
    };

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|e| e.to_string())?;
    let client_version = fetch_client_version(&client).await;
    let (_region, shard) = fetch_region_and_shard(
        &client,
        &tokens.access_token,
        tokens.id_token.as_deref(),
        &tokens.entitlements_token,
        &tokens.puuid,
        &client_version,
        fallback_region,
    )
    .await;

    let mut headers = HeaderMap::new();
    headers.insert(
        AUTHORIZATION,
        HeaderValue::from_str(&format!("Bearer {}", tokens.access_token)).map_err(|e| e.to_string())?,
    );
    headers.insert(
        "X-Riot-Entitlements-JWT",
        HeaderValue::from_str(&tokens.entitlements_token).map_err(|e| e.to_string())?,
    );
    headers.insert("X-Riot-ClientPlatform", HeaderValue::from_static(CLIENT_PLATFORM));
    headers.insert(
        "X-Riot-ClientVersion",
        HeaderValue::from_str(&client_version).map_err(|e| e.to_string())?,
    );

    let pd_base = format!("https://pd.{}.a.pvp.net", shard);
    let subject_puuid = target_puuid.unwrap_or(&tokens.puuid);

    // 1. Fetch competitive updates to map MatchID -> RankedRatingEarned
    let mut rr_map = std::collections::HashMap::<String, i32>::new();
    // competitiveupdates rejects endIndex above 20, so cap it there and
    // retry a few parameter shapes until one returns RR data.
    for url in [
        format!(
            "{}/mmr/v1/players/{}/competitiveupdates?startIndex=0&endIndex=20&queue=competitive",
            pd_base, subject_puuid
        ),
        format!(
            "{}/mmr/v1/players/{}/competitiveupdates?startIndex=0&endIndex=20",
            pd_base, subject_puuid
        ),
        format!(
            "{}/mmr/v1/players/{}/competitiveupdates?startIndex=0&endIndex=10&queue=competitive",
            pd_base, subject_puuid
        ),
    ] {
        if !rr_map.is_empty() {
            break;
        }
        if let Ok(cu_resp) = client.get(&url).headers(headers.clone()).send().await {
            if let Ok(cu_json) = cu_resp.json::<Value>().await {
                if let Some(arr) = cu_json["Matches"].as_array() {
                    for m in arr {
                        if let Some(id) = m["MatchID"].as_str() {
                            let rr = m["RankedRatingEarned"].as_i64().unwrap_or(0) as i32;
                            if rr != 0 {
                                rr_map.insert(id.to_string(), rr);
                            }
                        }
                    }
                }
            }
        }
    }

    // 2. Fetch all-mode match history with status check and retry (429 / 5xx / stale 401 token / empty body).
    // Calling .json() directly on an unchecked response caused opaque "Invalid match history JSON:
    // error decoding response body" errors whenever Riot PD rate-limited or returned an empty/error body.
    let hist_url = format!(
        "{}/match-history/v1/history/{}?startIndex={}&endIndex={}",
        pd_base, subject_puuid, start, end
    );
    let mut refreshed_token = false;
    let mut hist_json: Option<Value> = None;
    let mut last_err = String::new();
    for attempt in 0..3u32 {
        let hist_resp = match client
            .get(&hist_url)
            .headers(headers.clone())
            .send()
            .await
        {
            Ok(r) => r,
            Err(e) => {
                last_err = format!("Failed to fetch match history: {}", e);
                if attempt < 2 {
                    tokio::time::sleep(std::time::Duration::from_millis(500 * (attempt as u64 + 1))).await;
                    continue;
                }
                break;
            }
        };

        let status = hist_resp.status();
        let status_code = status.as_u16();
        let retry_after_ms = hist_resp
            .headers()
            .get("retry-after")
            .and_then(|v| v.to_str().ok())
            .and_then(|s| s.trim().parse::<u64>().ok())
            .map(|secs| (secs * 1000).clamp(500, 2500));

        if status_code == 401 && !refreshed_token {
            if let Some(pid) = profile_id {
                refreshed_token = true;
                evict_cached_tokens(&format!("profile:{}", pid)).await;
                if let Ok(fresh) = get_tokens_from_profile(pid).await {
                    if let Ok(auth_val) = HeaderValue::from_str(&format!("Bearer {}", fresh.access_token)) {
                        headers.insert(AUTHORIZATION, auth_val);
                    }
                    if let Ok(ent_val) = HeaderValue::from_str(&fresh.entitlements_token) {
                        headers.insert("X-Riot-Entitlements-JWT", ent_val);
                    }
                    continue;
                }
            }
        }

        if status_code == 429 && attempt < 2 {
            let wait_ms = retry_after_ms.unwrap_or(700 * (attempt as u64 + 1));
            last_err = format!("Match history rate-limited (HTTP 429)");
            tokio::time::sleep(std::time::Duration::from_millis(wait_ms)).await;
            continue;
        }

        if status.is_server_error() && attempt < 2 {
            last_err = format!("Match history service error (HTTP {})", status_code);
            tokio::time::sleep(std::time::Duration::from_millis(500 * (attempt as u64 + 1))).await;
            continue;
        }

        let body = hist_resp
            .text()
            .await
            .map_err(|e| format!("Failed to read match history response: {}", e))?;

        if !status.is_success() {
            let snippet = body.trim().chars().take(160).collect::<String>();
            if snippet.is_empty() {
                last_err = format!("Match history HTTP {}", status_code);
            } else {
                last_err = format!("Match history HTTP {}: {}", status_code, snippet);
            }
            break;
        }

        if body.trim().is_empty() {
            last_err = "Match history returned an empty response".to_string();
            if attempt < 2 {
                tokio::time::sleep(std::time::Duration::from_millis(400 * (attempt as u64 + 1))).await;
                continue;
            }
            break;
        }

        match serde_json::from_str::<Value>(&body) {
            Ok(parsed) => {
                hist_json = Some(parsed);
                break;
            }
            Err(e) => {
                let snippet = body.trim().chars().take(120).collect::<String>();
                last_err = format!("Invalid match history JSON ({}): {}", e, snippet);
                break;
            }
        }
    }

    let hist_json = hist_json.ok_or_else(|| {
        if last_err.is_empty() {
            "Failed to fetch match history".to_string()
        } else {
            last_err
        }
    })?;

    let matches_arr = hist_json["History"]
        .as_array()
        .cloned()
        .unwrap_or_default();

    // Fetch per-match details with bounded concurrency (max 3 in-flight) so we
    // stay fast without triggering Riot PD 429 rate-limits (which caused 0/0/0 entries).
    let sem = std::sync::Arc::new(tokio::sync::Semaphore::new(3));
    let mut handles = Vec::new();
    for m in matches_arr.into_iter().take(count.unwrap_or(8) as usize) {
        let match_id = match m["MatchID"].as_str() {
            Some(id) if !id.is_empty() => id.to_string(),
            _ => continue,
        };
        let raw_queue = m["QueueID"].as_str().unwrap_or("unrated").to_lowercase();
        let is_ranked = raw_queue == "competitive";
        let queue = match raw_queue.as_str() {
            "competitive" => "Competitive".to_string(),
            "unrated" => "Unrated".to_string(),
            "swiftplay" => "Swiftplay".to_string(),
            "spikerush" => "Spike Rush".to_string(),
            "deathmatch" => "Deathmatch".to_string(),
            "hurm" => "Team Deathmatch".to_string(),
            "premier" => "Premier".to_string(),
            other => other.to_string(),
        };
        let rr_change = rr_map.get(&match_id).copied().unwrap_or(0);
        let start_time_ms = m["GameStartTime"].as_u64().unwrap_or(0);
        let client = client.clone();
        let headers = headers.clone();
        let pd_base = pd_base.clone();
        let subject_puuid = subject_puuid.to_string();
        let sem = sem.clone();
        handles.push(tokio::spawn(async move {
        let _permit = sem.acquire_owned().await.ok();

        let mut map_id = String::new();
        let mut agent_id = None;
        let mut kills = 0u32;
        let mut deaths = 0u32;
        let mut assists = 0u32;
        let mut team_score = 0u32;
        let mut enemy_score = 0u32;
        let mut won = rr_change > 0;

        let url = format!("{}/match-details/v1/matches/{}", pd_base, match_id);
        let mut md_resp_opt = None;
        for attempt in 0..2 {
            if let Ok(resp) = client.get(&url).headers(headers.clone()).send().await {
                if resp.status().as_u16() == 429 && attempt == 0 {
                    tokio::time::sleep(std::time::Duration::from_millis(600)).await;
                    continue;
                }
                if resp.status().is_success() {
                    md_resp_opt = Some(resp);
                }
                break;
            }
        }
        if let Some(md_resp) = md_resp_opt {
            if let Ok(md_json) = md_resp.json::<Value>().await {
                map_id = md_json["matchInfo"]["mapId"].as_str().unwrap_or("").to_string();
                let mut my_team = String::new();
                if let Some(players) = md_json["players"].as_array() {
                    for p in players {
                        if p["subject"].as_str() == Some(subject_puuid.as_str()) {
                            agent_id = p["characterId"].as_str().map(|s| s.to_string());
                            my_team = p["teamId"].as_str().unwrap_or("").to_string();
                            kills = p["stats"]["kills"].as_u64().unwrap_or(0) as u32;
                            deaths = p["stats"]["deaths"].as_u64().unwrap_or(0) as u32;
                            assists = p["stats"]["assists"].as_u64().unwrap_or(0) as u32;
                            break;
                        }
                    }
                }
                if let Some(teams) = md_json["teams"].as_array() {
                    for t in teams {
                        let tid = t["teamId"].as_str().unwrap_or("");
                        let rounds = t["roundsWon"].as_u64().unwrap_or(0) as u32;
                        if tid == my_team {
                            team_score = rounds;
                            won = t["won"].as_bool().unwrap_or(won);
                        } else {
                            enemy_score = rounds;
                        }
                    }
                }
            }
        }

        MatchHistoryEntry {
            match_id,
            map_id,
            queue,
            is_ranked,
            agent_id,
            kills,
            deaths,
            assists,
            team_score,
            enemy_score,
            won,
            rr_change,
            start_time_ms,
        }
        }));
    }
    let mut entries = Vec::with_capacity(handles.len());
    for h in handles {
        if let Ok(entry) = h.await {
            entries.push(entry);
        }
    }

    Ok(entries)
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct LiveMatchPlayer {
    pub puuid: String,
    #[serde(rename = "riotId")]
    pub riot_id: String,
    #[serde(rename = "agentId")]
    pub agent_id: Option<String>,
    #[serde(rename = "teamId")]
    pub team_id: String,
    pub level: u32,
    pub incognito: bool,
    #[serde(rename = "rankTier")]
    pub rank_tier: String,
    #[serde(rename = "rankDivision")]
    pub rank_division: u32,
    pub rr: u32,
    #[serde(rename = "peakTier")]
    pub peak_tier: Option<String>,
    #[serde(rename = "peakDivision")]
    pub peak_division: Option<u32>,
    #[serde(rename = "partyId")]
    pub party_id: Option<String>,
    #[serde(rename = "playerCardId")]
    pub player_card_id: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct LiveMatchData {
    #[serde(rename = "inMatch")]
    pub in_match: bool,
    pub phase: String,
    #[serde(rename = "mapId")]
    pub map_id: String,
    #[serde(rename = "queueId")]
    pub queue_id: String,
    #[serde(rename = "allyScore")]
    pub ally_score: Option<u32>,
    #[serde(rename = "enemyScore")]
    pub enemy_score: Option<u32>,
    pub players: Vec<LiveMatchPlayer>,
}

/// Build a client for the local Riot Client API (lockfile port + Basic auth).
fn local_riot_client() -> Option<(reqwest::Client, String, String)> {
    let lp = get_lockfile_path().ok()?;
    let content = read_locked_file(&lp).ok()?;
    let parts: Vec<&str> = content.trim().split(':').collect();
    if parts.len() < 4 {
        return None;
    }
    let auth = format!(
        "Basic {}",
        base64::engine::general_purpose::STANDARD.encode(format!("riot:{}", parts[3]))
    );
    let client = reqwest::Client::builder()
        .danger_accept_invalid_certs(true)
        .timeout(std::time::Duration::from_secs(3))
        .build()
        .ok()?;
    Some((client, parts[2].to_string(), auth))
}

/// Fallback Riot ID resolution through the local Riot Client, for players the
/// PD name-service omitted (e.g. some incognito/private accounts).
///
/// Two sources, both used by other trackers (ValoCoach ships the namesets
/// endpoint in its binary):
/// 1. `chat/v5/participants` — participants carry `game_name` / `game_tag`
///    directly. Only trusted when the signed-in client account is the same
///    account the live match was fetched for.
/// 2. `player-account/lookup/v1/namesets-for-puuids` — batch PUUID -> Riot ID
///    lookup. The response shape is not publicly documented, so parsing is
///    deliberately tolerant (`namesets[]` or a bare array; `gnt.gameName` /
///    `game_name` / `GameName` field spellings).
async fn resolve_names_locally(
    missing: &[String],
    self_puuid: &str,
) -> std::collections::HashMap<String, String> {
    let mut out = std::collections::HashMap::new();
    if missing.is_empty() {
        return out;
    }
    let Some((lc, port, auth)) = local_riot_client() else {
        return out;
    };
    let wanted: std::collections::HashSet<&str> = missing.iter().map(|p| p.as_str()).collect();

    let lockfile_is_self = get_tokens_from_lockfile()
        .await
        .map(|t| t.puuid == self_puuid)
        .unwrap_or(false);
    if lockfile_is_self {
        if let Ok(pr) = lc
            .get(format!("https://127.0.0.1:{}/chat/v5/participants", port))
            .header("Authorization", &auth)
            .send()
            .await
        {
            if let Ok(pjson) = pr.json::<Value>().await {
                if let Some(parr) = pjson["participants"].as_array() {
                    for item in parr {
                        let ep = item["puuid"].as_str().unwrap_or("");
                        let gn = item["game_name"].as_str().unwrap_or("").trim();
                        let gt = item["game_tag"].as_str().unwrap_or("");
                        if wanted.contains(ep) && !gn.is_empty() {
                            out.insert(ep.to_string(), format!("{}#{}", gn, gt));
                        }
                    }
                }
            }
        }
    }

    let still_missing: Vec<String> = missing
        .iter()
        .filter(|p| !out.contains_key(*p))
        .cloned()
        .collect();
    if !still_missing.is_empty() {
        // Try the bare-array body first, then the wrapped-object body.
        for body in [
            serde_json::json!(still_missing),
            serde_json::json!({ "puuids": still_missing }),
        ] {
            if let Ok(nr) = lc
                .post(format!(
                    "https://127.0.0.1:{}/player-account/lookup/v1/namesets-for-puuids",
                    port
                ))
                .header("Authorization", &auth)
                .json(&body)
                .send()
                .await
            {
                if let Ok(njson) = nr.json::<Value>().await {
                    let entries = njson["namesets"]
                        .as_array()
                        .or_else(|| njson.as_array());
                    if let Some(entries) = entries {
                        for e in entries {
                            let ep = e["puuid"]
                                .as_str()
                                .or_else(|| e["Puuid"].as_str())
                                .or_else(|| e["subject"].as_str())
                                .unwrap_or("");
                            let gnt = if e["gnt"].is_object() { &e["gnt"] } else { e };
                            let gn = gnt["gameName"]
                                .as_str()
                                .or_else(|| gnt["game_name"].as_str())
                                .or_else(|| gnt["GameName"].as_str())
                                .unwrap_or("")
                                .trim();
                            let gt = gnt["tagLine"]
                                .as_str()
                                .or_else(|| gnt["tag_line"].as_str())
                                .or_else(|| gnt["TagLine"].as_str())
                                .unwrap_or("");
                            if wanted.contains(ep) && !gn.is_empty() {
                                out.entry(ep.to_string())
                                    .or_insert_with(|| format!("{}#{}", gn, gt));
                            }
                        }
                    }
                }
            }
            if still_missing.iter().all(|p| out.contains_key(p)) {
                break;
            }
        }
    }

    out
}

pub async fn fetch_live_match(
    profile_id: Option<&str>,
    fallback_region: Option<&str>,
) -> Result<LiveMatchData, String> {
    let tokens = match profile_id {
        Some(pid) => get_tokens_from_profile(pid).await?,
        None => get_tokens_from_lockfile().await?,
    };

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|e| e.to_string())?;
    let client_version = fetch_client_version(&client).await;
    let (region, shard) = fetch_region_and_shard(
        &client,
        &tokens.access_token,
        tokens.id_token.as_deref(),
        &tokens.entitlements_token,
        &tokens.puuid,
        &client_version,
        fallback_region,
    )
    .await;

    let mut headers = HeaderMap::new();
    headers.insert(
        AUTHORIZATION,
        HeaderValue::from_str(&format!("Bearer {}", tokens.access_token)).map_err(|e| e.to_string())?,
    );
    headers.insert(
        "X-Riot-Entitlements-JWT",
        HeaderValue::from_str(&tokens.entitlements_token).map_err(|e| e.to_string())?,
    );
    headers.insert("X-Riot-ClientPlatform", HeaderValue::from_static(CLIENT_PLATFORM));
    headers.insert(
        "X-Riot-ClientVersion",
        HeaderValue::from_str(&client_version).map_err(|e| e.to_string())?,
    );

    let glz_region = match region.to_lowercase().as_str() {
        "latam" | "br" | "na" => "na",
        "eu" => "eu",
        "kr" => "kr",
        _ => "ap",
    };
    let glz_base = format!("https://glz-{}-1.{}.a.pvp.net", glz_region, shard);
    let pd_base = format!("https://pd.{}.a.pvp.net", shard);

    let mut phase = "none".to_string();
    let mut map_id = String::new();
    let mut queue_id = String::new();
    let mut raw_players: Vec<(String, Option<String>, String, u32, bool, Option<String>)> = Vec::new();

    // 1. Check Core-Game (in-game)
    let mut current_match_id = String::new();
    if let Ok(resp) = client
        .get(format!("{}/core-game/v1/players/{}", glz_base, tokens.puuid))
        .headers(headers.clone())
        .send()
        .await
    {
        if resp.status().is_success() {
            if let Ok(json) = resp.json::<Value>().await {
                if let Some(match_id) = json["MatchID"].as_str() {
                    if let Ok(m_resp) = client
                        .get(format!("{}/core-game/v1/matches/{}", glz_base, match_id))
                        .headers(headers.clone())
                        .send()
                        .await
                    {
                        if let Ok(m_json) = m_resp.json::<Value>().await {
                            phase = "ingame".to_string();
                            map_id = m_json["MapID"].as_str().unwrap_or("").to_string();
                            queue_id = m_json["MatchmakingData"]["QueueID"]
                                .as_str()
                                .unwrap_or("unrated")
                                .to_string();
                            if let Some(arr) = m_json["Players"].as_array() {
                                for p in arr {
                                    let subj = p["Subject"].as_str().unwrap_or("").to_string();
                                    let agent = p["CharacterID"].as_str().map(|s| s.to_string());
                                    let team = p["TeamID"].as_str().unwrap_or("Blue").to_string();
                                    let lvl = p["PlayerIdentity"]["AccountLevel"].as_u64().unwrap_or(1) as u32;
                                    let incog = p["PlayerIdentity"]["Incognito"].as_bool().unwrap_or(false);
                                    let card = p["PlayerIdentity"]["PlayerCardID"]
                                        .as_str()
                                        .filter(|s| !s.is_empty())
                                        .map(|s| s.to_string());
                                    if !subj.is_empty() {
                                        raw_players.push((subj, agent, team, lvl, incog, card));
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    // 2. Check Pregame (Agent Select) if not in-game

    if phase == "none" {
        if let Ok(resp) = client
            .get(format!("{}/pregame/v1/players/{}", glz_base, tokens.puuid))
            .headers(headers.clone())
            .send()
            .await
        {
            if resp.status().is_success() {
                if let Ok(json) = resp.json::<Value>().await {
                    if let Some(match_id) = json["MatchID"].as_str() {
                        if let Ok(m_resp) = client
                            .get(format!("{}/pregame/v1/matches/{}", glz_base, match_id))
                            .headers(headers.clone())
                            .send()
                            .await
                        {
                            if let Ok(m_json) = m_resp.json::<Value>().await {
                                phase = "pregame".to_string();
                                current_match_id = match_id.to_string();
                                map_id = m_json["MapID"].as_str().unwrap_or("").to_string();
                                queue_id = m_json["QueueID"].as_str().unwrap_or("unrated").to_string();
                                if let Some(arr) = m_json["AllyTeam"]["Players"].as_array() {
                                    for p in arr {
                                        let subj = p["Subject"].as_str().unwrap_or("").to_string();
                                        let agent = p["CharacterID"].as_str().map(|s| s.to_string());
                                        let lvl = p["PlayerIdentity"]["AccountLevel"].as_u64().unwrap_or(1) as u32;
                                        let incog = p["PlayerIdentity"]["Incognito"].as_bool().unwrap_or(false);
                                        let card = p["PlayerIdentity"]["PlayerCardID"]
                                            .as_str()
                                            .filter(|s| !s.is_empty())
                                            .map(|s| s.to_string());
                                        if !subj.is_empty() {
                                            raw_players.push((subj, agent, "Blue".to_string(), lvl, incog, card));
                                        }
                                    }
                                }
                                // Resolve enemy team in pregame:
                                // 1) EnemyTeam / Teams in pregame/v1/matches (if provided)
                                // 2) Local Riot Client chat/v6/conversations (ares-coregame, ares-pregame, all MUCs) + chat/v5/participants?cid=...
                                let ally_set: std::collections::HashSet<String> =
                                    raw_players.iter().map(|p| p.0.clone()).collect();
                                let mut seen = std::collections::HashSet::new();

                                if let Some(arr) = m_json["EnemyTeam"]["Players"].as_array() {
                                    for p in arr {
                                        let subj = p["Subject"].as_str().unwrap_or("").to_string();
                                        let agent = p["CharacterID"].as_str().map(|s| s.to_string());
                                        let lvl = p["PlayerIdentity"]["AccountLevel"].as_u64().unwrap_or(0) as u32;
                                        let incog = p["PlayerIdentity"]["Incognito"].as_bool().unwrap_or(false);
                                        let card = p["PlayerIdentity"]["PlayerCardID"]
                                            .as_str()
                                            .filter(|s| !s.is_empty())
                                            .map(|s| s.to_string());
                                        if !subj.is_empty() && !ally_set.contains(&subj) && seen.insert(subj.clone()) {
                                            raw_players.push((subj, agent, "Red".to_string(), lvl, incog, card));
                                        }
                                    }
                                }
                                if let Some(teams) = m_json["Teams"].as_array() {
                                    for t in teams {
                                        if let Some(arr) = t["Players"].as_array() {
                                            for p in arr {
                                                let subj = p["Subject"].as_str().unwrap_or("").to_string();
                                                let agent = p["CharacterID"].as_str().map(|s| s.to_string());
                                                let lvl = p["PlayerIdentity"]["AccountLevel"].as_u64().unwrap_or(0) as u32;
                                                let incog = p["PlayerIdentity"]["Incognito"].as_bool().unwrap_or(false);
                                                let card = p["PlayerIdentity"]["PlayerCardID"]
                                                    .as_str()
                                                    .filter(|s| !s.is_empty())
                                                    .map(|s| s.to_string());
                                                if !subj.is_empty() && !ally_set.contains(&subj) && seen.insert(subj.clone()) {
                                                    raw_players.push((subj, agent, "Red".to_string(), lvl, incog, card));
                                                }
                                            }
                                        }
                                    }
                                }

                                // Enemy roster cache: pregame loadouts reveal the
                                // enemy team once; agent picks then update via the
                                // pregame payload, so later polls skip local chat.
                                let enemy_cache = PREGAME_ENEMY_CACHE
                                    .get_or_init(|| tokio::sync::Mutex::new(std::collections::HashMap::new()));
                                if seen.is_empty() {
                                    let cached = {
                                        let guard = enemy_cache.lock().await;
                                        guard.get(match_id).cloned()
                                    };
                                    if let Some(enemies) = cached {
                                        for ep in enemies {
                                            if !ally_set.contains(&ep) && seen.insert(ep.clone()) {
                                                raw_players.push((ep, None, "Red".to_string(), 0, false, None));
                                            }
                                        }
                                    }
                                }

                                // Pregame loadouts list ALL 10 players during agent select
                                // (proven 2026-12-21) — this is the enemy-team route.
                                if seen.is_empty() {
                                    if let Ok(lr) = client
                                        .get(format!("{}/pregame/v1/matches/{}/loadouts", glz_base, match_id))
                                        .headers(headers.clone())
                                        .send()
                                        .await
                                    {
                                        if let Ok(ljson) = lr.json::<Value>().await {
                                            let subjects: Vec<String> = ljson["Loadouts"]
                                                .as_array()
                                                .map(|arr| {
                                                    arr.iter()
                                                        .filter_map(|l| l["Subject"].as_str().map(|s| s.to_string()))
                                                        .collect()
                                                })
                                                .unwrap_or_default();
                                            for ep in subjects {
                                                if !ally_set.contains(&ep) && seen.insert(ep.clone()) {
                                                    raw_players.push((ep, None, "Red".to_string(), 0, false, None));
                                                }
                                            }
                                        }
                                    }
                                }

                                // NOTE: pregame chat is team-only, so participants can only
                                // reveal enemies once the coregame all-chat conversation
                                // exists (provisioned/loading). Guard on the signed-in
                                // client account matching the fetched profile, otherwise
                                // another account's lobby would be shown as "enemies".
                                let lockfile_is_self = get_tokens_from_lockfile()
                                    .await
                                    .map(|t| t.puuid == tokens.puuid || ally_set.contains(&t.puuid))
                                    .unwrap_or(false);
                                if seen.is_empty() && lockfile_is_self {
                                    if let Ok(lp) = get_lockfile_path() {
                                        if let Ok(content) = read_locked_file(&lp) {
                                            let parts: Vec<&str> = content.trim().split(':').collect();
                                            if parts.len() >= 4 {
                                                let port = parts[2];
                                                let pw = parts[3];
                                                let auth = format!("Basic {}", base64::engine::general_purpose::STANDARD.encode(format!("riot:{}", pw)));
                                                if let Ok(lc) = reqwest::Client::builder()
                                                    .danger_accept_invalid_certs(true)
                                                    .timeout(std::time::Duration::from_secs(3))
                                                    .build()
                                                {
                                                    let mut match_cids: Vec<String> = Vec::new();
                                                    for conv_ep in [
                                                        format!("https://127.0.0.1:{}/chat/v6/conversations", port),
                                                        format!("https://127.0.0.1:{}/chat/v6/conversations/ares-coregame", port),
                                                        format!("https://127.0.0.1:{}/chat/v6/conversations/ares-pregame", port),
                                                    ] {
                                                        if !match_cids.is_empty() {
                                                            break;
                                                        }
                                                        if let Ok(cr) = lc.get(&conv_ep).header("Authorization", &auth).send().await {
                                                            if let Ok(cjson) = cr.json::<Value>().await {
                                                                if let Some(convs) = cjson["conversations"].as_array() {
                                                                    for c in convs {
                                                                        if let Some(cid) = c["cid"].as_str() {
                                                                            let lower = cid.to_lowercase();
                                                                            // The match room cid looks like
                                                                            // {uuid}@{shard}.pvp.net with
                                                                            // global_readership=true and
                                                                            // direct_messages=false; it does
                                                                            // not contain pregame/ares-.
                                                                            let is_group_room = c["direct_messages"].as_bool() == Some(false)
                                                                                && !lower.contains("parties");
                                                                            if is_group_room
                                                                                || lower.contains("pregame")
                                                                                || lower.contains("coregame")
                                                                                || (lower.contains("@ares-") && !lower.contains("parties"))
                                                                            {
                                                                                if !match_cids.iter().any(|x| x == cid) {
                                                                                    match_cids.push(cid.to_string());
                                                                                }
                                                                                // Conversations may carry the room's
                                                                                // occupants inline (all 10 during
                                                                                // agent select), under an unknown key,
                                                                                // or one entry per occupant. Harvest
                                                                                // every non-ally puuid found anywhere
                                                                                // in the conversation object.
                                                                                let harvest = |ep: &str, raw: &mut Vec<(String, Option<String>, String, u32, bool, Option<String>)>, seen: &mut std::collections::HashSet<String>| {
                                                                                    if !ep.is_empty() && !ally_set.contains(ep) && seen.insert(ep.to_string()) {
                                                                                        raw.push((ep.to_string(), None, "Red".to_string(), 0, false, None));
                                                                                    }
                                                                                };
                                                                                if let Some(ep) = c["puuid"].as_str() {
                                                                                    harvest(ep, &mut raw_players, &mut seen);
                                                                                }
                                                                                if let Some(obj) = c.as_object() {
                                                                                    for v in obj.values() {
                                                                                        if let Some(parr) = v.as_array() {
                                                                                            for item in parr {
                                                                                                if let Some(ep) = item["puuid"].as_str() {
                                                                                                    harvest(ep, &mut raw_players, &mut seen);
                                                                                                }
                                                                                            }
                                                                                        }
                                                                                    }
                                                                                }
                                                                            }
                                                                        }
                                                                    }
                                                                }
                                                            }
                                                        }
                                                    }

                                                    // Conversations list can be empty even in agent
                                                    // select; try cids derived from the pregame
                                                    // payload's MUCName and the match ID directly.
                                                    let muc = m_json["MUCName"].as_str().unwrap_or("").to_string();
                                                    for cand in [
                                                        muc.clone(),
                                                        format!("{}@ares-pregame.pvp.net", muc),
                                                        format!("{}@ares-pregame.pvp.net", match_id),
                                                        format!("{}@ares-coregame.pvp.net", match_id),
                                                    ] {
                                                        if !cand.is_empty() && !cand.starts_with('@') && !match_cids.contains(&cand) {
                                                            match_cids.push(cand);
                                                        }
                                                    }

                                                    for cid in &match_cids {
                                                        if !seen.is_empty() {
                                                            break;
                                                        }
                                                        if let Ok(pr) = lc
                                                            .get(format!("https://127.0.0.1:{}/chat/v5/participants", port))
                                                            .query(&[("cid", cid)])
                                                            .header("Authorization", &auth)
                                                            .send()
                                                            .await
                                                        {
                                                            if let Ok(pjson) = pr.json::<Value>().await {
                                                                if let Some(parr) = pjson["participants"].as_array() {
                                                                    for item in parr {
                                                                        let ep = item["puuid"].as_str().unwrap_or("").to_string();
                                                                        if !ep.is_empty() && !ally_set.contains(&ep) && seen.insert(ep.clone()) {
                                                                            raw_players.push((ep, None, "Red".to_string(), 0, false, None));
                                                                        }
                                                                    }
                                                                }
                                                            }
                                                        }
                                                    }

                                                    // Messages route (what ValoCoach/Xuhana reads):
                                                    // harvest sender puuids from the pregame room.
                                                    if seen.is_empty() {
                                                        for cid in &match_cids {
                                                            if let Ok(mr) = lc
                                                                .get(format!("https://127.0.0.1:{}/chat/v6/messages", port))
                                                                .query(&[("cid", cid)])
                                                                .header("Authorization", &auth)
                                                                .send()
                                                                .await
                                                            {
                                                                if let Ok(mjson) = mr.json::<Value>().await {
                                                                    if let Some(marr) = mjson["messages"].as_array() {
                                                                        for item in marr {
                                                                            let ep = item["puuid"].as_str().unwrap_or("").to_string();
                                                                            if !ep.is_empty() && !ally_set.contains(&ep) && seen.insert(ep.clone()) {
                                                                                raw_players.push((ep, None, "Red".to_string(), 0, false, None));
                                                                            }
                                                                        }
                                                                    }
                                                                }
                                                            }
                                                        }
                                                    }

                                                    if seen.is_empty() {
                                                        if let Ok(pr) = lc
                                                            .get(format!("https://127.0.0.1:{}/chat/v5/participants", port))
                                                            .header("Authorization", &auth)
                                                            .send()
                                                            .await
                                                        {
                                                            if let Ok(pjson) = pr.json::<Value>().await {
                                                                if let Some(parr) = pjson["participants"].as_array() {
                                                                    for item in parr {
                                                                        let cid_raw = item["cid"].as_str().unwrap_or("");
                                                                        let cid = cid_raw.to_lowercase();
                                                                        let ep = item["puuid"].as_str().unwrap_or("").to_string();
                                                                        // match_cids already includes the match
                                                                        // chat room ({uuid}@{shard}.pvp.net),
                                                                        // whose cid matches none of the
                                                                        // patterns below.
                                                                        if (match_cids.iter().any(|x| x == cid_raw)
                                                                            || cid.contains("pregame")
                                                                            || cid.contains("coregame")
                                                                            || (cid.contains("@ares-") && !cid.contains("parties")))
                                                                            && !ep.is_empty()
                                                                            && !ally_set.contains(&ep)
                                                                            && seen.insert(ep.clone())
                                                                        {
                                                                            raw_players.push((ep, None, "Red".to_string(), 0, false, None));
                                                                        }
                                                                    }
                                                                }
                                                            }
                                                        }
                                                    }
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    if phase == "none" {
        return Ok(LiveMatchData {
            in_match: false,
            phase,
            map_id,
            queue_id,
            ally_score: None,
            enemy_score: None,
            players: Vec::new(),
        });
    }

    // Cache the pregame enemy roster so the next poll skips local chat.
    if phase == "pregame" && !current_match_id.is_empty() {
        let enemies: Vec<String> = raw_players
            .iter()
            .filter(|pl| pl.2 == "Red")
            .map(|pl| pl.0.clone())
            .collect();
        if !enemies.is_empty() {
            let enemy_cache = PREGAME_ENEMY_CACHE
                .get_or_init(|| tokio::sync::Mutex::new(std::collections::HashMap::new()));
            let mut guard = enemy_cache.lock().await;
            guard.insert(current_match_id.clone(), enemies);
        }
    }

    // 3. Batch-resolve Riot IDs via name-service
    let puuids: Vec<String> = raw_players.iter().map(|p| p.0.clone()).collect();
    let mut name_map = std::collections::HashMap::<String, String>::new();
    if let Ok(n_resp) = client
        .put(format!("{}/name-service/v2/players", pd_base))
        .headers(headers.clone())
        .json(&puuids)
        .send()
        .await
    {
        if let Ok(arr) = n_resp.json::<Vec<Value>>().await {
            for item in arr {
                if let (Some(sub), Some(gn), Some(tl)) = (
                    item["Subject"].as_str(),
                    item["GameName"].as_str(),
                    item["TagLine"].as_str(),
                ) {
                    if !gn.trim().is_empty() {
                        name_map.insert(sub.to_string(), format!("{}#{}", gn, tl));
                    }
                }
            }
        }
    }

    // Fallback 1: local Riot Client (chat participants + namesets lookup) for
    // any player name-service omitted.
    let missing_after_name_service: Vec<String> = raw_players
        .iter()
        .map(|p| p.0.clone())
        .filter(|p| !name_map.contains_key(p))
        .collect();
    if !missing_after_name_service.is_empty() {
        for (p, full) in resolve_names_locally(&missing_after_name_service, &tokens.puuid).await {
            name_map.entry(p).or_insert(full);
        }
    }

    // Fallback 2: match history for any player still unresolved.
    let missing_puuids: Vec<String> = raw_players
        .iter()
        .map(|p| p.0.clone())
        .filter(|p| !name_map.contains_key(p))
        .collect();
    if !missing_puuids.is_empty() {
        let mut f_handles = Vec::with_capacity(missing_puuids.len());
        for m_puuid in missing_puuids {
            let c = client.clone();
            let h = headers.clone();
            let pd = pd_base.clone();
            f_handles.push(tokio::spawn(async move {
                let hr = c
                    .get(format!("{}/match-history/v1/history/{}?startIndex=0&endIndex=1", pd, m_puuid))
                    .headers(h.clone())
                    .timeout(std::time::Duration::from_secs(4))
                    .send()
                    .await
                    .ok()?;
                let hj: Value = hr.json().await.ok()?;
                let mid = hj["History"].as_array()?.first()?["MatchID"].as_str()?;
                let mr = c
                    .get(format!("{}/match-details/v1/matches/{}", pd, mid))
                    .headers(h)
                    .timeout(std::time::Duration::from_secs(4))
                    .send()
                    .await
                    .ok()?;
                let mj: Value = mr.json().await.ok()?;
                let pl = mj["players"].as_array()?.iter().find(|p| p["subject"].as_str() == Some(m_puuid.as_str()))?;
                let gn = pl["gameName"].as_str()?.trim();
                let tl = pl["tagLine"].as_str().unwrap_or("");
                if gn.is_empty() {
                    return None;
                }
                Some((m_puuid, format!("{}#{}", gn, tl)))
            }));
        }
        for fh in f_handles {
            if let Ok(Some((p, full))) = fh.await {
                name_map.insert(p, full);
            }
        }
    }

    let mut handles = Vec::with_capacity(raw_players.len());
    for (puuid, agent_id, team_id, level, incognito, player_card_id) in raw_players {
        let riot_id = name_map
            .get(&puuid)
            .cloned()
            .unwrap_or_else(|| "Player".to_string());
        let c = client.clone();
        let h = headers.clone();
        let pd = pd_base.clone();
        handles.push(tokio::spawn(async move {
            let mut rank_tier = "Unranked".to_string();
            let mut rank_division = 0u32;
            let mut rr = 0u32;
            let mut peak_tier = None;
            let mut peak_division = None;

            static LIVE_MMR_CACHE: std::sync::OnceLock<
                tokio::sync::Mutex<
                    std::collections::HashMap<
                        String,
                        (std::time::Instant, String, u32, u32, Option<String>, Option<u32>),
                    >,
                >,
            > = std::sync::OnceLock::new();
            let cache = LIVE_MMR_CACHE.get_or_init(|| tokio::sync::Mutex::new(std::collections::HashMap::new()));
            let cached_mmr = {
                let guard = cache.lock().await;
                guard.get(&puuid).and_then(|(ts, rt, rd, r, pt, pd)| {
                    if ts.elapsed().as_secs() < 120 {
                        Some((rt.clone(), *rd, *r, pt.clone(), *pd))
                    } else {
                        None
                    }
                })
            };

            if let Some((rt, rd, r, pt, pd)) = cached_mmr {
                rank_tier = rt;
                rank_division = rd;
                rr = r;
                peak_tier = pt;
                peak_division = pd;
            } else if let Ok(mmr_resp) = c
                .get(format!("{}/mmr/v1/players/{}", pd, puuid))
                .headers(h.clone())
                .timeout(std::time::Duration::from_secs(5))
                .send()
                .await
            {
                if let Ok(mmr_json) = mmr_resp.json::<Value>().await {
                    let active_act_id = get_season_context(&c, &h, &pd)
                        .await
                        .ok()
                        .and_then(|(id, _)| id);
                    let parsed = parse_mmr_ranks(&mmr_json, active_act_id.as_deref());
                    if parsed.current_tier >= 3 {
                        let (t_name, t_div) = tier_id_to_rank(parsed.current_tier);
                        rank_tier = t_name;
                        rank_division = t_div;
                        rr = parsed.current_rr;
                    }
                    if parsed.peak_tier >= 3 {
                        let (p_name, p_div) = tier_id_to_rank(parsed.peak_tier);
                        peak_tier = Some(p_name);
                        peak_division = Some(p_div);
                    }
                    if rank_tier != "Unranked" || peak_tier.is_some() {
                        let mut guard = cache.lock().await;
                        guard.insert(
                            puuid.clone(),
                            (
                                std::time::Instant::now(),
                                rank_tier.clone(),
                                rank_division,
                                rr,
                                peak_tier.clone(),
                                peak_division,
                            ),
                        );
                    }
                }
            }

            LiveMatchPlayer {
                puuid,
                riot_id,
                agent_id,
                team_id,
                level,
                incognito,
                rank_tier,
                rank_division,
                rr,
                peak_tier,
                peak_division,
                party_id: None,
                player_card_id,
            }
        }));
    }

    let mut players = Vec::with_capacity(handles.len());
    for h in handles {
        if let Ok(p) = h.await {
            players.push(p);
        }
    }

    // 4. Detect party groups:
    // (a) Active own party from GLZ /parties/v1
    if let Ok(pr) = client
        .get(format!("{}/parties/v1/players/{}", glz_base, tokens.puuid))
        .headers(headers.clone())
        .timeout(std::time::Duration::from_secs(3))
        .send()
        .await
    {
        if let Ok(pj) = pr.json::<Value>().await {
            if let Some(pid) = pj["CurrentPartyID"].as_str().filter(|s| !s.is_empty()) {
                if let Ok(dr) = client
                    .get(format!("{}/parties/v1/parties/{}", glz_base, pid))
                    .headers(headers.clone())
                    .timeout(std::time::Duration::from_secs(3))
                    .send()
                    .await
                {
                    if let Ok(dj) = dr.json::<Value>().await {
                        let mems: std::collections::HashSet<String> = dj["Members"]
                            .as_array()
                            .map(|arr| {
                                arr.iter()
                                    .filter_map(|m| m["Subject"].as_str().map(|s| s.to_string()))
                                    .collect()
                            })
                            .unwrap_or_default();
                        if mems.len() > 1 {
                            for p in &mut players {
                                if mems.contains(&p.puuid) {
                                    p.party_id = Some(pid.to_string());
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    // (b) Recent-match co-party detection for remaining players (especially
    // Enemy Team). Riot does not expose live party IDs for other players, so
    // infer from recent matches: same partyId in a recent match, or repeated
    // same-team co-play. Probe EVERY ungrouped player (the old first-4 probe
    // mostly hit allies, so enemy stacks never showed) in parallel, checking
    // each player's last 3 matches (a stack's latest game is not always the
    // one they queued together). Results cached per roster for 90s so the
    // 5s live poll does not re-probe.
    static LIVE_RECENT_PARTY_CACHE: std::sync::OnceLock<
        tokio::sync::Mutex<std::collections::HashMap<String, (std::time::Instant, std::collections::HashMap<String, String>)>>,
    > = std::sync::OnceLock::new();
    let party_cache = LIVE_RECENT_PARTY_CACHE
        .get_or_init(|| tokio::sync::Mutex::new(std::collections::HashMap::new()));

    let ungrouped_puuids: Vec<String> = players
        .iter()
        .filter(|p| p.party_id.is_none())
        .map(|p| p.puuid.clone())
        .collect();
    // Skip during pregame: probing delays the roster response exactly when
    // speed matters. Party bars fill in once the match is in-game.
    if phase != "pregame" && ungrouped_puuids.len() >= 2 {
        let mut roster_key_parts = ungrouped_puuids.clone();
        roster_key_parts.sort();
        let roster_key = format!("roster:{}", roster_key_parts.join(","));
        let cached_roster = {
            let guard = party_cache.lock().await;
            guard.get(&roster_key).and_then(|(ts, m)| {
                if ts.elapsed().as_secs() < 90 {
                    Some(m.clone())
                } else {
                    None
                }
            })
        };
        let co_party_map = if let Some(m) = cached_roster {
            m
        } else {
            // Fetch last-3 match IDs for every ungrouped player in parallel.
            let mut hist_handles = Vec::new();
            for probe in &ungrouped_puuids {
                let client = client.clone();
                let headers = headers.clone();
                let pd_base = pd_base.clone();
                let probe = probe.clone();
                hist_handles.push(tokio::spawn(async move {
                    let mut ids = Vec::new();
                    if let Ok(resp) = client
                        .get(format!(
                            "{}/match-history/v1/history/{}?startIndex=0&endIndex=3",
                            pd_base, probe
                        ))
                        .headers(headers)
                        .timeout(std::time::Duration::from_secs(3))
                        .send()
                        .await
                    {
                        if let Ok(j) = resp.json::<Value>().await {
                            if let Some(hist) = j["History"].as_array() {
                                for x in hist {
                                    if let Some(mid) = x["MatchID"].as_str() {
                                        ids.push(mid.to_string());
                                    }
                                }
                            }
                        }
                    }
                    ids
                }));
            }
            let mut match_ids: Vec<String> = Vec::new();
            for h in hist_handles {
                if let Ok(ids) = h.await {
                    for id in ids {
                        if !match_ids.contains(&id) {
                            match_ids.push(id);
                        }
                    }
                }
            }
            // Fetch party maps for those matches in parallel (cached per match).
            let mut detail_handles = Vec::new();
            for mid in match_ids {
                let cached = {
                    let guard = party_cache.lock().await;
                    guard.get(&mid).and_then(|(ts, m)| {
                        if ts.elapsed().as_secs() < 600 {
                            Some(m.clone())
                        } else {
                            None
                        }
                    })
                };
                if let Some(m) = cached {
                    detail_handles.push(tokio::spawn(async move { (mid, m) }));
                    continue;
                }
                let client = client.clone();
                let headers = headers.clone();
                let pd_base = pd_base.clone();
                detail_handles.push(tokio::spawn(async move {
                    // subject -> "partyId|teamId"
                    let mut m = std::collections::HashMap::new();
                    if let Ok(resp) = client
                        .get(format!("{}/match-details/v1/matches/{}", pd_base, mid))
                        .headers(headers)
                        .timeout(std::time::Duration::from_secs(4))
                        .send()
                        .await
                    {
                        if let Ok(j) = resp.json::<Value>().await {
                            let q_prev = j["matchInfo"]["queueID"].as_str().unwrap_or("");
                            let is_custom =
                                j["matchInfo"]["provisioningFlowID"].as_str() == Some("CustomGame");
                            if q_prev != "deathmatch" && !is_custom {
                                if let Some(mplayers) = j["players"].as_array() {
                                    for mp in mplayers {
                                        if let (Some(sub), Some(pid)) = (
                                            mp["subject"].as_str(),
                                            mp["partyId"].as_str(),
                                        ) {
                                            if !pid.is_empty() {
                                                let tid = mp["teamId"].as_str().unwrap_or("");
                                                m.insert(
                                                    sub.to_string(),
                                                    format!("{}|{}", pid, tid),
                                                );
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                    (mid, m)
                }));
            }
            let mut match_party_maps: Vec<std::collections::HashMap<String, String>> = Vec::new();
            for h in detail_handles {
                if let Ok((mid, m)) = h.await {
                    if !m.is_empty() {
                        // Populate the per-match cache the lookup above reads;
                        // without this every 90s roster expiry re-fetches up
                        // to ~30 match details in one burst.
                        let mut guard = party_cache.lock().await;
                        guard.insert(mid, (std::time::Instant::now(), m.clone()));
                        drop(guard);
                        match_party_maps.push(m);
                    }
                }
            }

            let ungrouped_set: std::collections::HashSet<String> =
                ungrouped_puuids.iter().cloned().collect();
            let team_by_puuid: std::collections::HashMap<&str, &str> = players
                .iter()
                .map(|p| (p.puuid.as_str(), p.team_id.as_str()))
                .collect();
            let mut co_party_map: std::collections::HashMap<String, String> =
                std::collections::HashMap::new();
            // Same partyId in any checked recent match (same current team).
            for match_parties in &match_party_maps {
                let mut counts: std::collections::HashMap<(String, String), Vec<String>> =
                    std::collections::HashMap::new();
                for (sub, pid_team) in match_parties {
                    if ungrouped_set.contains(sub) {
                        if let Some(&tid) = team_by_puuid.get(sub.as_str()) {
                            let pid = pid_team.split('|').next().unwrap_or("");
                            counts
                                .entry((tid.to_string(), pid.to_string()))
                                .or_default()
                                .push(sub.clone());
                        }
                    }
                }
                for ((_tid, pid), members) in counts {
                    if members.len() >= 2 {
                        for sub in members {
                            co_party_map
                                .entry(sub)
                                .or_insert_with(|| format!("recent-{}", pid));
                        }
                    }
                }
            }
            // Repeated same-team co-play (>=2 checked matches together) for
            // anyone still ungrouped — catches stacks whose partyId rotated.
            let mut pair_counts: std::collections::HashMap<(String, String), u32> =
                std::collections::HashMap::new();
            for match_parties in &match_party_maps {
                let present: Vec<&String> = match_parties
                    .keys()
                    .filter(|s| ungrouped_set.contains(*s))
                    .collect();
                for i in 0..present.len() {
                    for j in (i + 1)..present.len() {
                        let (a, b) = (present[i], present[j]);
                        // Same team now and same team in that match.
                        let same_now = team_by_puuid.get(a.as_str())
                            == team_by_puuid.get(b.as_str());
                        let team_a = match_parties[a].split('|').nth(1).unwrap_or("");
                        let team_b = match_parties[b].split('|').nth(1).unwrap_or("");
                        if same_now && !team_a.is_empty() && team_a == team_b {
                            let key = if a < b {
                                (a.clone(), b.clone())
                            } else {
                                (b.clone(), a.clone())
                            };
                            *pair_counts.entry(key).or_insert(0) += 1;
                        }
                    }
                }
            }
            // Union the repeated co-play pairs into components first: pair
            // ids would split a trio (a-b, a-c, b-c) and leave one member
            // with a group of one, which the UI does not render.
            let mut parent: std::collections::HashMap<String, String> =
                std::collections::HashMap::new();
            fn find(
                parent: &mut std::collections::HashMap<String, String>,
                x: &str,
            ) -> String {
                let p = parent.get(x).cloned().unwrap_or_else(|| x.to_string());
                if p == x {
                    return p;
                }
                let root = find(parent, &p);
                parent.insert(x.to_string(), root.clone());
                root
            }
            for ((a, b), n) in &pair_counts {
                if *n >= 2
                    && !co_party_map.contains_key(a)
                    && !co_party_map.contains_key(b)
                {
                    parent.entry(a.clone()).or_insert_with(|| a.clone());
                    parent.entry(b.clone()).or_insert_with(|| b.clone());
                    let (ra, rb) = (find(&mut parent, a), find(&mut parent, b));
                    if ra != rb {
                        parent.insert(ra, rb);
                    }
                }
            }
            let members: Vec<String> = parent.keys().cloned().collect();
            for member in members {
                let root = find(&mut parent, &member);
                let gid = format!("coplay-{}", &root[..8.min(root.len())]);
                co_party_map.entry(member).or_insert(gid);
            }
            if !match_party_maps.is_empty() {
                let mut guard = party_cache.lock().await;
                guard.insert(roster_key, (std::time::Instant::now(), co_party_map.clone()));
            }
            co_party_map
        };
        for p in &mut players {
            if p.party_id.is_none() {
                if let Some(pid) = co_party_map.get(&p.puuid) {
                    p.party_id = Some(pid.clone());
                }
            }
        }
    }

    // 5. Read live round score from local Riot Client chat/v4/presences
    let mut ally_score: Option<u32> = None;
    let mut enemy_score: Option<u32> = None;
    if phase == "ingame" {
        if let Ok(lp) = get_lockfile_path() {
            if let Ok(content) = read_locked_file(&lp) {
                let parts: Vec<&str> = content.trim().split(':').collect();
                if parts.len() >= 4 {
                    let port = parts[2];
                    let pw = parts[3];
                    let auth = format!(
                        "Basic {}",
                        base64::engine::general_purpose::STANDARD.encode(format!("riot:{}", pw))
                    );
                    if let Ok(lc) = reqwest::Client::builder()
                        .danger_accept_invalid_certs(true)
                        .timeout(std::time::Duration::from_secs(2))
                        .build()
                    {
                        if let Ok(pr) = lc
                            .get(format!("https://127.0.0.1:{}/chat/v4/presences", port))
                            .header("Authorization", auth)
                            .send()
                            .await
                        {
                            if let Ok(pjson) = pr.json::<Value>().await {
                                if let Some(presences) = pjson["presences"].as_array() {
                                    for item in presences {
                                        if item["puuid"].as_str() == Some(tokens.puuid.as_str())
                                            && item["product"].as_str() == Some("valorant")
                                        {
                                            if let Some(priv_b64) = item["private"].as_str() {
                                                if let Ok(decoded) =
                                                    base64::engine::general_purpose::STANDARD
                                                        .decode(priv_b64)
                                                {
                                                    if let Ok(priv_json) =
                                                        serde_json::from_slice::<Value>(&decoded)
                                                    {
                                                        let mpd = &priv_json["matchPresenceData"];
                                                        let pyd = &priv_json["partyPresenceData"];
                                                        ally_score = priv_json
                                                            ["partyOwnerMatchScoreAllyTeam"]
                                                            .as_u64()
                                                            .or_else(|| {
                                                                mpd["partyOwnerMatchScoreAllyTeam"]
                                                                    .as_u64()
                                                            })
                                                            .or_else(|| {
                                                                pyd["partyOwnerMatchScoreAllyTeam"]
                                                                    .as_u64()
                                                            })
                                                            .map(|v| v as u32);
                                                        enemy_score = priv_json
                                                            ["partyOwnerMatchScoreEnemyTeam"]
                                                            .as_u64()
                                                            .or_else(|| {
                                                                mpd["partyOwnerMatchScoreEnemyTeam"]
                                                                    .as_u64()
                                                            })
                                                            .or_else(|| {
                                                                pyd["partyOwnerMatchScoreEnemyTeam"]
                                                                    .as_u64()
                                                            })
                                                            .map(|v| v as u32);
                                                    }
                                                }
                                            }
                                            break;
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    Ok(LiveMatchData {
        in_match: true,
        phase,
        map_id,
        queue_id,
        ally_score,
        enemy_score,
        players,
    })
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct LoadoutGun {
    #[serde(rename = "gunId")]
    pub gun_id: String,
    #[serde(rename = "skinId")]
    pub skin_id: String,
    #[serde(rename = "chromaId")]
    pub chroma_id: String,
    #[serde(rename = "buddyId")]
    pub buddy_id: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct FetchedLoadoutData {
    #[serde(rename = "playerCardId")]
    pub player_card_id: Option<String>,
    #[serde(rename = "playerTitleId")]
    pub player_title_id: Option<String>,
    pub guns: Vec<LoadoutGun>,
    #[serde(rename = "ownedSkinLevelIds")]
    pub owned_skin_level_ids: Vec<String>,
    #[serde(rename = "ownedChromaIds")]
    pub owned_chroma_ids: Vec<String>,
    #[serde(default)]
    pub sprays: Vec<String>,
    #[serde(default)]
    pub flexes: Vec<String>,
}

pub async fn fetch_account_loadout(
    profile_id: Option<&str>,
    fallback_region: Option<&str>,
) -> Result<FetchedLoadoutData, String> {
    let tokens = match profile_id {
        Some(pid) => get_tokens_from_profile(pid).await?,
        None => get_tokens_from_lockfile().await?,
    };

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|e| e.to_string())?;
    let client_version = fetch_client_version(&client).await;
    let (_region, shard) = fetch_region_and_shard(
        &client,
        &tokens.access_token,
        tokens.id_token.as_deref(),
        &tokens.entitlements_token,
        &tokens.puuid,
        &client_version,
        fallback_region,
    )
    .await;

    let mut headers = HeaderMap::new();
    headers.insert(
        AUTHORIZATION,
        HeaderValue::from_str(&format!("Bearer {}", tokens.access_token)).map_err(|e| e.to_string())?,
    );
    headers.insert(
        "X-Riot-Entitlements-JWT",
        HeaderValue::from_str(&tokens.entitlements_token).map_err(|e| e.to_string())?,
    );
    headers.insert("X-Riot-ClientPlatform", HeaderValue::from_static(CLIENT_PLATFORM));
    headers.insert(
        "X-Riot-ClientVersion",
        HeaderValue::from_str(&client_version).map_err(|e| e.to_string())?,
    );

    let pd_base = format!("https://pd.{}.a.pvp.net", shard);
    let mut last_err = String::new();
    let mut loadout_resp = None;
    for endpoint in [
        format!("{}/personalization/v3/players/{}/playerloadout", pd_base, tokens.puuid),
        format!("{}/personalization/v2/players/{}/playerloadout", pd_base, tokens.puuid),
    ] {
        for attempt in 0..2 {
            match client.get(&endpoint).headers(headers.clone()).send().await {
                Ok(r) if r.status().is_success() => {
                    loadout_resp = Some(r);
                    break;
                }
                Ok(r) => {
                    last_err = format!("HTTP {} from loadout endpoint", r.status());
                    break;
                }
                Err(e) => {
                    last_err = e.to_string();
                    if attempt == 0 {
                        tokio::time::sleep(std::time::Duration::from_millis(400)).await;
                    }
                }
            }
        }
        if loadout_resp.is_some() {
            break;
        }
    }
    let resp = loadout_resp
        .ok_or_else(|| format!("Failed to fetch loadout: {}", last_err))?;

    let json: Value = resp
        .json()
        .await
        .map_err(|e| format!("Invalid loadout JSON: {}", e))?;

    let mut owned_skin_level_ids = Vec::new();
    if let Ok(ent_resp) = client
        .get(format!(
            "{}/store/v1/entitlements/{}/e7c63390-eda7-46e0-bb7a-a6abdacd2433",
            pd_base, tokens.puuid
        ))
        .headers(headers.clone())
        .send()
        .await
    {
        if let Ok(ent_json) = ent_resp.json::<Value>().await {
            if let Some(arr) = ent_json["Entitlements"].as_array() {
                for item in arr {
                    if let Some(id) = item["ItemID"].as_str() {
                        owned_skin_level_ids.push(id.to_string());
                    }
                }
            }
        }
    }

    let mut owned_chroma_ids = Vec::new();
    if let Ok(ch_resp) = client
        .get(format!(
            "{}/store/v1/entitlements/{}/3ad1b2b2-acdb-4524-852f-954a76ddae0a",
            pd_base, tokens.puuid
        ))
        .headers(headers)
        .send()
        .await
    {
        if let Ok(ch_json) = ch_resp.json::<Value>().await {
            if let Some(arr) = ch_json["Entitlements"].as_array() {
                for item in arr {
                    if let Some(id) = item["ItemID"].as_str() {
                        owned_chroma_ids.push(id.to_string());
                    }
                }
            }
        }
    }

    let player_card_id = json["Identity"]["PlayerCardID"].as_str().map(|s| s.to_string());
    let player_title_id = json["Identity"]["PlayerTitleID"].as_str().map(|s| s.to_string());
    let mut guns = Vec::new();
    if let Some(arr) = json["Guns"].as_array() {
        for g in arr {
            if let (Some(gun_id), Some(skin_id), Some(chroma_id)) = (
                g["ID"].as_str(),
                g["SkinID"].as_str(),
                g["ChromaID"].as_str(),
            ) {
                guns.push(LoadoutGun {
                    gun_id: gun_id.to_string(),
                    skin_id: skin_id.to_string(),
                    chroma_id: chroma_id.to_string(),
                    buddy_id: g["CharmID"].as_str().map(|s| s.to_string()),
                });
            }
        }
    }

    let mut sprays = Vec::new();
    if let Some(arr) = json["Sprays"].as_array() {
        for s in arr {
            if let Some(id) = s["SprayID"].as_str() {
                if !id.is_empty() && id != "00000000-0000-0000-0000-000000000000" {
                    sprays.push(id.to_string());
                }
            }
        }
    }

    Ok(FetchedLoadoutData {
        player_card_id,
        player_title_id,
        guns,
        owned_skin_level_ids,
        owned_chroma_ids,
        sprays,
        flexes: Vec::new(),
    })
}

pub async fn fetch_live_player_loadout(
    profile_id: Option<&str>,
    fallback_region: Option<&str>,
    target_puuid: &str,
) -> Result<FetchedLoadoutData, String> {
    let tokens = match profile_id {
        Some(pid) => get_tokens_from_profile(pid).await?,
        None => get_tokens_from_lockfile().await?,
    };

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|e| e.to_string())?;
    let client_version = fetch_client_version(&client).await;
    let (region, shard) = fetch_region_and_shard(
        &client,
        &tokens.access_token,
        tokens.id_token.as_deref(),
        &tokens.entitlements_token,
        &tokens.puuid,
        &client_version,
        fallback_region,
    )
    .await;

    let mut headers = HeaderMap::new();
    headers.insert(
        AUTHORIZATION,
        HeaderValue::from_str(&format!("Bearer {}", tokens.access_token)).map_err(|e| e.to_string())?,
    );
    headers.insert(
        "X-Riot-Entitlements-JWT",
        HeaderValue::from_str(&tokens.entitlements_token).map_err(|e| e.to_string())?,
    );
    headers.insert("X-Riot-ClientPlatform", HeaderValue::from_static(CLIENT_PLATFORM));
    headers.insert(
        "X-Riot-ClientVersion",
        HeaderValue::from_str(&client_version).map_err(|e| e.to_string())?,
    );

    let glz_region = match region.to_lowercase().as_str() {
        "latam" | "br" | "na" => "na",
        "eu" => "eu",
        "kr" => "kr",
        _ => "ap",
    };
    let glz_base = format!("https://glz-{}-1.{}.a.pvp.net", glz_region, shard);

    let mut loadouts_url = None;
    let mut player_card_id = None;
    let mut player_title_id = None;

    // Try core-game first
    if let Ok(resp) = client
        .get(format!("{}/core-game/v1/players/{}", glz_base, tokens.puuid))
        .headers(headers.clone())
        .send()
        .await
    {
        if resp.status().is_success() {
            if let Ok(json) = resp.json::<Value>().await {
                if let Some(mid) = json["MatchID"].as_str() {
                    loadouts_url = Some(format!("{}/core-game/v1/matches/{}/loadouts", glz_base, mid));
                    if let Ok(m_resp) = client
                        .get(format!("{}/core-game/v1/matches/{}", glz_base, mid))
                        .headers(headers.clone())
                        .send()
                        .await
                    {
                        if let Ok(m_json) = m_resp.json::<Value>().await {
                            if let Some(arr) = m_json["Players"].as_array() {
                                if let Some(p) = arr.iter().find(|p| p["Subject"].as_str() == Some(target_puuid)) {
                                    player_card_id = p["PlayerIdentity"]["PlayerCardID"].as_str().map(|s| s.to_string());
                                    player_title_id = p["PlayerIdentity"]["PlayerTitleID"].as_str().map(|s| s.to_string());
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    // Fallback to pregame
    if loadouts_url.is_none() {
        if let Ok(resp) = client
            .get(format!("{}/pregame/v1/players/{}", glz_base, tokens.puuid))
            .headers(headers.clone())
            .send()
            .await
        {
            if resp.status().is_success() {
                if let Ok(json) = resp.json::<Value>().await {
                    if let Some(mid) = json["MatchID"].as_str() {
                        loadouts_url = Some(format!("{}/pregame/v1/matches/{}/loadouts", glz_base, mid));
                        if let Ok(m_resp) = client
                            .get(format!("{}/pregame/v1/matches/{}", glz_base, mid))
                            .headers(headers.clone())
                            .send()
                            .await
                        {
                            if let Ok(m_json) = m_resp.json::<Value>().await {
                                if let Some(arr) = m_json["AllyTeam"]["Players"].as_array() {
                                    if let Some(p) = arr.iter().find(|p| p["Subject"].as_str() == Some(target_puuid)) {
                                        player_card_id = p["PlayerIdentity"]["PlayerCardID"].as_str().map(|s| s.to_string());
                                        player_title_id = p["PlayerIdentity"]["PlayerTitleID"].as_str().map(|s| s.to_string());
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    let url = loadouts_url.ok_or_else(|| "Not currently in a live match".to_string())?;
    let l_resp = client
        .get(&url)
        .headers(headers)
        .send()
        .await
        .map_err(|e| format!("Failed to fetch live loadouts: {}", e))?;
    let l_json: Value = l_resp
        .json()
        .await
        .map_err(|e| format!("Invalid live loadouts JSON: {}", e))?;

    let mut guns = Vec::new();
    let mut sprays = Vec::new();
    let mut flexes = Vec::new();
    if let Some(arr) = l_json["Loadouts"].as_array() {
        if let Some(entry) = arr.iter().find(|e| {
            e["Subject"].as_str() == Some(target_puuid)
                || e["Loadout"]["Subject"].as_str() == Some(target_puuid)
        }) {
            let loadout_obj = if entry["Loadout"].is_object() {
                &entry["Loadout"]
            } else {
                entry
            };
            let items = &loadout_obj["Items"];
            if let Some(obj) = items.as_object() {
                for (gun_id, item_val) in obj {
                    let sockets = &item_val["Sockets"];
                    let skin_id = sockets["bcef87d6-209b-46c6-8b19-fbe40bd95abc"]["Item"]["ID"]
                        .as_str()
                        .unwrap_or("")
                        .to_string();
                    let chroma_id = sockets["3ad1b2b2-acdb-4524-852f-954a76ddae0a"]["Item"]["ID"]
                        .as_str()
                        .unwrap_or("")
                        .to_string();
                    let buddy_id = sockets["77258665-71d1-4623-bc72-44db9bd5b3b3"]["Item"]["ID"]
                        .as_str()
                        .map(|s| s.to_string());
                    if !skin_id.is_empty() {
                        guns.push(LoadoutGun {
                            gun_id: gun_id.clone(),
                            skin_id,
                            chroma_id,
                            buddy_id,
                        });
                    }
                }
            }
            if let Some(s_arr) = loadout_obj["Sprays"]["SpraySelections"].as_array() {
                for s in s_arr {
                    if let Some(sid) = s["SprayID"].as_str() {
                        if !sid.is_empty()
                            && sid != "00000000-0000-0000-0000-000000000000"
                            && !sprays.iter().any(|x| x == sid)
                        {
                            sprays.push(sid.to_string());
                        }
                    }
                }
            }
            if let Some(e_arr) = loadout_obj["Expressions"]["AESSelections"].as_array() {
                for ex in e_arr {
                    if let Some(aid) = ex["AssetID"].as_str() {
                        if !aid.is_empty()
                            && aid != "00000000-0000-0000-0000-000000000000"
                            && !flexes.iter().any(|x| x == aid)
                        {
                            flexes.push(aid.to_string());
                        }
                    }
                }
            }
        }
    }

    Ok(FetchedLoadoutData {
        player_card_id,
        player_title_id,
        guns,
        owned_skin_level_ids: Vec::new(),
        owned_chroma_ids: Vec::new(),
        sprays,
        flexes,
    })
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RiotFriend {
    pub puuid: String,
    pub pid: String,
    #[serde(rename = "gameName")]
    pub game_name: String,
    #[serde(rename = "gameTag")]
    pub game_tag: String,
    pub note: String,
    pub state: String, // "online" | "away" | "dnd" | "offline"
    pub product: String,
    #[serde(rename = "sessionState")]
    pub session_state: String,
    pub queue: String,
    #[serde(rename = "matchMap")]
    pub match_map: String,
    #[serde(rename = "allyScore")]
    pub ally_score: Option<u32>,
    #[serde(rename = "enemyScore")]
    pub enemy_score: Option<u32>,
    #[serde(rename = "accountLevel")]
    pub account_level: Option<u32>,
    #[serde(rename = "competitiveTier")]
    pub competitive_tier: Option<u32>,
    #[serde(rename = "playerCardId")]
    pub player_card_id: String,
    #[serde(rename = "partySize")]
    pub party_size: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RiotChatMessage {
    pub id: String,
    pub body: String,
    pub from: String,
    pub time: String,
    pub incoming: bool,
}

async fn get_lockfile_client() -> Result<(reqwest::Client, String, String), String> {
    let lockfile_path = get_lockfile_path()?;
    if !lockfile_path.exists() {
        return Err("Riot Client is not running. Open Riot Client / VALORANT to see live friends.".to_string());
    }
    let content = read_locked_file(&lockfile_path)?;
    let parts: Vec<&str> = content.trim().split(':').collect();
    if parts.len() < 4 {
        return Err("Invalid lockfile format. Try restarting Riot Client.".to_string());
    }
    let port = parts[2].to_string();
    let password = parts[3];
    let auth_header = format!("Basic {}", BASE64.encode(format!("riot:{}", password)));

    let client = reqwest::Client::builder()
        .danger_accept_invalid_certs(true)
        .timeout(std::time::Duration::from_secs(8))
        .build()
        .map_err(|e| e.to_string())?;

    Ok((client, port, auth_header))
}

/// Fetch live Riot Client friends list + presence statuses from the local lockfile API
pub async fn fetch_riot_friends() -> Result<Vec<RiotFriend>, String> {
    let (client, port, auth_header) = get_lockfile_client().await?;

    let friends_res: Value = client
        .get(format!("https://127.0.0.1:{}/chat/v4/friends", port))
        .header(AUTHORIZATION, &auth_header)
        .send()
        .await
        .map_err(|e| format!("Failed to reach Riot Client friends API: {}", e))?
        .json()
        .await
        .map_err(|e| format!("Invalid friends JSON: {}", e))?;

    let presences_res: Value = client
        .get(format!("https://127.0.0.1:{}/chat/v4/presences", port))
        .header(AUTHORIZATION, &auth_header)
        .send()
        .await
        .map_err(|e| format!("Failed to reach Riot Client presences API: {}", e))?
        .json()
        .await
        .unwrap_or(Value::Null);

    let mut presence_map: std::collections::HashMap<
        String,
        (
            String,
            String,
            String,
            String,
            String,
            Option<u32>,
            Option<u32>,
            Option<u32>,
            String,
            Option<u32>,
            Option<u32>,
        ),
    > = std::collections::HashMap::new();

    if let Some(presences) = presences_res["presences"].as_array() {
        for p in presences {
            let Some(puuid) = p["puuid"].as_str() else { continue };
            let raw_state = p["state"].as_str().unwrap_or("offline");
            let state = match raw_state {
                "chat" | "online" | "dnd" | "away" => raw_state.to_string(),
                _ => "offline".to_string(),
            };
            let product = p["product"].as_str().unwrap_or("").to_string();
            let mut session_state = String::new();
            let mut queue = String::new();
            let mut match_map = String::new();
            let mut ally_score = None;
            let mut enemy_score = None;
            let mut account_level = None;
            let mut player_card_id = String::new();
            let mut party_size = None;
            let mut competitive_tier = None;

            if let Some(priv_b64) = p["private"].as_str() {
                if !priv_b64.is_empty() {
                    use base64::Engine;
                    let decoded_bytes = if priv_b64.trim_start().starts_with('{') {
                        Some(priv_b64.as_bytes().to_vec())
                    } else {
                        BASE64
                            .decode(priv_b64)
                            .or_else(|_| base64::engine::general_purpose::STANDARD_NO_PAD.decode(priv_b64.trim_end_matches('=')))
                            .or_else(|_| base64::engine::general_purpose::URL_SAFE_NO_PAD.decode(priv_b64.trim_end_matches('=')))
                            .ok()
                    };
                    if let Some(decoded) = decoded_bytes {
                        if let Ok(priv_json) = serde_json::from_slice::<Value>(&decoded) {
                            let mpd = &priv_json["matchPresenceData"];
                            let ppd = &priv_json["playerPresenceData"];
                            let pyd = &priv_json["partyPresenceData"];
                            session_state = priv_json["sessionLoopState"]
                                .as_str()
                                .or_else(|| mpd["sessionLoopState"].as_str())
                                .unwrap_or("")
                                .to_string();
                            queue = priv_json["queueId"]
                                .as_str()
                                .or_else(|| mpd["queueId"].as_str())
                                .or_else(|| pyd["queueId"].as_str())
                                .unwrap_or("")
                                .to_string();
                            match_map = priv_json["matchMap"]
                                .as_str()
                                .or_else(|| mpd["matchMap"].as_str())
                                .unwrap_or("")
                                .to_string();
                            ally_score = priv_json["partyOwnerMatchScoreAllyTeam"]
                                .as_u64()
                                .or_else(|| mpd["partyOwnerMatchScoreAllyTeam"].as_u64())
                                .or_else(|| pyd["partyOwnerMatchScoreAllyTeam"].as_u64())
                                .map(|v| v as u32);
                            enemy_score = priv_json["partyOwnerMatchScoreEnemyTeam"]
                                .as_u64()
                                .or_else(|| mpd["partyOwnerMatchScoreEnemyTeam"].as_u64())
                                .or_else(|| pyd["partyOwnerMatchScoreEnemyTeam"].as_u64())
                                .map(|v| v as u32);
                            account_level = priv_json["accountLevel"]
                                .as_u64()
                                .or_else(|| ppd["accountLevel"].as_u64())
                                .map(|v| v as u32);
                            player_card_id = priv_json["playerCardId"]
                                .as_str()
                                .or_else(|| ppd["playerCardId"].as_str())
                                .unwrap_or("")
                                .to_string();
                            party_size = priv_json["partySize"]
                                .as_u64()
                                .or_else(|| pyd["partySize"].as_u64())
                                .map(|v| v as u32);
                            competitive_tier = priv_json["competitiveTier"]
                                .as_u64()
                                .or_else(|| ppd["competitiveTier"].as_u64())
                                .map(|v| v as u32);
                        }
                    }
                }
            }

            let should_insert = match presence_map.get(puuid) {
                None => true,
                Some(existing) => {
                    (product == "valorant" || !session_state.is_empty())
                        && (existing.1 != "valorant" && existing.2.is_empty())
                }
            };
            if should_insert {
                presence_map.insert(
                    puuid.to_string(),
                    (
                        state,
                        product,
                        session_state,
                        queue,
                        match_map,
                        ally_score,
                        enemy_score,
                        account_level,
                        player_card_id,
                        party_size,
                        competitive_tier,
                    ),
                );
            }
        }
    }

    let mut list = Vec::new();
    if let Some(friends) = friends_res["friends"].as_array() {
        for f in friends {
            let puuid = f["puuid"].as_str().unwrap_or("").to_string();
            let pid = f["pid"].as_str().unwrap_or("").to_string();
            let game_name = f["game_name"]
                .as_str()
                .or_else(|| f["name"].as_str())
                .unwrap_or("Unknown")
                .to_string();
            let game_tag = f["game_tag"].as_str().unwrap_or("").to_string();
            let note = f["note"].as_str().unwrap_or("").to_string();

            let (
                state,
                product,
                session_state,
                queue,
                match_map,
                ally_score,
                enemy_score,
                account_level,
                player_card_id,
                party_size,
                competitive_tier,
            ) = presence_map.get(&puuid).cloned().unwrap_or_else(|| {
                (
                    "offline".to_string(),
                    String::new(),
                    String::new(),
                    String::new(),
                    String::new(),
                    None,
                    None,
                    None,
                    String::new(),
                    None,
                    None,
                )
            });

            list.push(RiotFriend {
                puuid,
                pid,
                game_name,
                game_tag,
                note,
                state,
                product,
                session_state,
                queue,
                match_map,
                ally_score,
                enemy_score,
                account_level,
                player_card_id,
                party_size,
                competitive_tier,
            });
        }
    }

    // Sort: online/dnd/away first, then offline alphabetically
    list.sort_by(|a, b| {
        let rank = |s: &str| match s {
            "chat" | "online" => 0,
            "dnd" => 1,
            "away" => 2,
            "mobile" => 3,
            _ => 4,
        };
        rank(&a.state)
            .cmp(&rank(&b.state))
            .then_with(|| a.game_name.to_lowercase().cmp(&b.game_name.to_lowercase()))
    });

    Ok(list)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RiotFriendRequest {
    pub puuid: String,
    pub pid: String,
    #[serde(rename = "gameName")]
    pub game_name: String,
    #[serde(rename = "gameTag")]
    pub game_tag: String,
    pub subscription: String, // "pending_in" | "pending_out"
}

pub async fn fetch_friend_requests() -> Result<Vec<RiotFriendRequest>, String> {
    let (client, port, auth_header) = get_lockfile_client().await?;
    let json: Value = client
        .get(format!("https://127.0.0.1:{}/chat/v4/friendrequests", port))
        .header(AUTHORIZATION, &auth_header)
        .send()
        .await
        .map_err(|e| format!("Failed to fetch friend requests: {}", e))?
        .json()
        .await
        .map_err(|e| format!("Invalid friend requests JSON: {}", e))?;

    let mut out = Vec::new();
    if let Some(arr) = json["requests"].as_array() {
        for r in arr {
            let sub = r["subscription"].as_str().unwrap_or("pending_in").to_string();
            if sub != "pending_in" {
                continue;
            }
            let puuid = r["puuid"].as_str().unwrap_or("").to_string();
            let pid = r["pid"].as_str().unwrap_or("").to_string();
            let game_name = r["game_name"].as_str().or_else(|| r["name"].as_str()).unwrap_or("Unknown").to_string();
            let game_tag = r["game_tag"].as_str().unwrap_or("").to_string();
            if !puuid.is_empty() {
                out.push(RiotFriendRequest {
                    puuid,
                    pid,
                    game_name,
                    game_tag,
                    subscription: sub,
                });
            }
        }
    }
    Ok(out)
}

pub async fn respond_friend_request(
    puuid: &str,
    game_name: &str,
    game_tag: &str,
    accept: bool,
) -> Result<(), String> {
    let (client, port, auth_header) = get_lockfile_client().await?;
    if accept {
        let body = serde_json::json!({
            "puuid": puuid,
            "game_name": game_name,
            "game_tag": game_tag
        });
        client
            .post(format!("https://127.0.0.1:{}/chat/v4/friends", port))
            .header(AUTHORIZATION, &auth_header)
            .json(&body)
            .send()
            .await
            .map_err(|e| format!("Failed to accept friend request: {}", e))?;
    } else {
        let body = serde_json::json!({ "puuid": puuid });
        client
            .delete(format!("https://127.0.0.1:{}/chat/v4/friendrequests", port))
            .header(AUTHORIZATION, &auth_header)
            .json(&body)
            .send()
            .await
            .map_err(|e| format!("Failed to decline friend request: {}", e))?;
    }
    Ok(())
}

/// Fetch direct chat history with a friend via local Riot Client
pub async fn fetch_friend_messages(pid: &str) -> Result<Vec<RiotChatMessage>, String> {
    let (client, port, auth_header) = get_lockfile_client().await?;
    let url = format!("https://127.0.0.1:{}/chat/v6/messages?cid={}", port, pid);

    let json: Value = client
        .get(&url)
        .header(AUTHORIZATION, &auth_header)
        .send()
        .await
        .map_err(|e| format!("Failed to fetch chat messages: {}", e))?
        .json()
        .await
        .map_err(|e| format!("Invalid chat JSON: {}", e))?;

    let mut msgs = Vec::new();
    if let Some(arr) = json["messages"].as_array() {
        for m in arr {
            let from = m["mid"].as_str().unwrap_or("").to_string();
            let pid_from = m["pid"].as_str().unwrap_or("");
            msgs.push(RiotChatMessage {
                id: m["id"].as_str().unwrap_or(&from).to_string(),
                body: m["body"].as_str().unwrap_or("").to_string(),
                from: pid_from.to_string(),
                time: m["time"].as_str().unwrap_or("").to_string(),
                incoming: pid_from == pid,
            });
        }
    }
    Ok(msgs)
}

/// Send a direct chat message to a friend via local Riot Client
pub async fn send_friend_message(pid: &str, message: &str) -> Result<(), String> {
    let (client, port, auth_header) = get_lockfile_client().await?;
    let res = client
        .post(format!("https://127.0.0.1:{}/chat/v6/messages", port))
        .header(AUTHORIZATION, &auth_header)
        .json(&serde_json::json!({
            "cid": pid,
            "message": message,
            "type": "chat"
        }))
        .send()
        .await
        .map_err(|e| format!("Failed to send message: {}", e))?;

    if !res.status().is_success() {
        let status = res.status();
        let text = res.text().await.unwrap_or_default();
        return Err(format!("Riot chat error ({}): {}", status, text));
    }
    Ok(())
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PartyMember {
    pub puuid: String,
    #[serde(rename = "riotId")]
    pub riot_id: String,
    #[serde(rename = "playerCardId")]
    pub player_card_id: String,
    pub level: u32,
    #[serde(rename = "isReady")]
    pub is_ready: bool,
    #[serde(rename = "isLeader")]
    pub is_leader: bool,
    #[serde(rename = "rankTier")]
    pub rank_tier: String,
    #[serde(rename = "rankDivision")]
    pub rank_division: u32,
    #[serde(rename = "pingMs")]
    pub ping_ms: Option<u32>,
    pub incognito: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PartyData {
    #[serde(rename = "inParty")]
    pub in_party: bool,
    #[serde(rename = "partyId")]
    pub party_id: String,
    pub state: String, // "DEFAULT" | "MATCHMAKING" | etc.
    #[serde(rename = "queueId")]
    pub queue_id: String,
    pub accessibility: String, // "OPEN" | "CLOSED"
    #[serde(rename = "inviteCode")]
    pub invite_code: String,
    #[serde(rename = "isLeader")]
    pub is_leader: bool,
    #[serde(rename = "selfPuuid")]
    pub self_puuid: String,
    pub members: Vec<PartyMember>,
}

async fn build_glz_context(
    profile_id: Option<&str>,
    fallback_region: Option<&str>,
) -> Result<(reqwest::Client, RiotTokens, HeaderMap, String, String), String> {
    let tokens = match profile_id {
        Some(pid) => get_tokens_from_profile(pid).await?,
        None => get_tokens_from_lockfile().await?,
    };
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(12))
        .build()
        .map_err(|e| e.to_string())?;
    let client_version = fetch_client_version(&client).await;
    let (region, shard) = fetch_region_and_shard(
        &client,
        &tokens.access_token,
        tokens.id_token.as_deref(),
        &tokens.entitlements_token,
        &tokens.puuid,
        &client_version,
        fallback_region,
    )
    .await;

    let mut headers = HeaderMap::new();
    headers.insert(
        AUTHORIZATION,
        HeaderValue::from_str(&format!("Bearer {}", tokens.access_token)).map_err(|e| e.to_string())?,
    );
    headers.insert(
        "X-Riot-Entitlements-JWT",
        HeaderValue::from_str(&tokens.entitlements_token).map_err(|e| e.to_string())?,
    );
    headers.insert("X-Riot-ClientPlatform", HeaderValue::from_static(CLIENT_PLATFORM));
    headers.insert(
        "X-Riot-ClientVersion",
        HeaderValue::from_str(&client_version).map_err(|e| e.to_string())?,
    );

    let glz_region = match region.to_lowercase().as_str() {
        "latam" | "br" | "na" => "na",
        "eu" => "eu",
        "kr" => "kr",
        _ => "ap",
    };
    let glz_base = format!("https://glz-{}-1.{}.a.pvp.net", glz_region, shard);
    let pd_base = format!("https://pd.{}.a.pvp.net", shard);
    Ok((client, tokens, headers, glz_base, pd_base))
}

/// Fetch live Lobby & Party info (party members, ready state, queue, accessibility, pings)
pub async fn fetch_party_lobby(
    profile_id: Option<&str>,
    fallback_region: Option<&str>,
) -> Result<PartyData, String> {
    let (client, tokens, headers, glz_base, pd_base) =
        build_glz_context(profile_id, fallback_region).await?;

    let player_resp = client
        .get(format!("{}/parties/v1/players/{}", glz_base, tokens.puuid))
        .headers(headers.clone())
        .send()
        .await
        .map_err(|e| format!("Failed to reach party API: {}", e))?;

    if !player_resp.status().is_success() {
        return Ok(PartyData {
            in_party: false,
            party_id: String::new(),
            state: "OFFLINE".to_string(),
            queue_id: String::new(),
            accessibility: "CLOSED".to_string(),
            invite_code: String::new(),
            is_leader: false,
            self_puuid: tokens.puuid,
            members: Vec::new(),
        });
    }

    let player_json: Value = player_resp.json().await.unwrap_or(Value::Null);
    let party_id = player_json["CurrentPartyID"]
        .as_str()
        .unwrap_or("")
        .to_string();

    if party_id.is_empty() {
        return Ok(PartyData {
            in_party: false,
            party_id: String::new(),
            state: "OFFLINE".to_string(),
            queue_id: String::new(),
            accessibility: "CLOSED".to_string(),
            invite_code: String::new(),
            is_leader: false,
            self_puuid: tokens.puuid,
            members: Vec::new(),
        });
    }

    let party_resp = client
        .get(format!("{}/parties/v1/parties/{}", glz_base, party_id))
        .headers(headers.clone())
        .send()
        .await
        .map_err(|e| format!("Failed to fetch party details: {}", e))?;

    if !party_resp.status().is_success() {
        return Ok(PartyData {
            in_party: false,
            party_id: String::new(),
            state: "OFFLINE".to_string(),
            queue_id: String::new(),
            accessibility: "CLOSED".to_string(),
            invite_code: String::new(),
            is_leader: false,
            self_puuid: tokens.puuid,
            members: Vec::new(),
        });
    }

    let party_json: Value = party_resp.json().await.unwrap_or(Value::Null);
    let state = party_json["State"].as_str().unwrap_or("DEFAULT").to_string();
    let accessibility = party_json["Accessibility"]
        .as_str()
        .unwrap_or("CLOSED")
        .to_string();
    let invite_code = party_json["InviteCode"]
        .as_str()
        .unwrap_or("")
        .to_string();
    let queue_id = party_json["MatchmakingData"]["QueueID"]
        .as_str()
        .unwrap_or("unrated")
        .to_string();

    let raw_members = party_json["Members"].as_array().cloned().unwrap_or_default();
    let puuids: Vec<String> = raw_members
        .iter()
        .filter_map(|m| m["Subject"].as_str().map(|s| s.to_string()))
        .collect();

    let mut name_map = std::collections::HashMap::new();
    if !puuids.is_empty() {
        if let Ok(ns_resp) = client
            .put(format!("{}/name-service/v2/players", pd_base))
            .headers(headers.clone())
            .json(&puuids)
            .send()
            .await
        {
            if let Ok(ns_arr) = ns_resp.json::<Vec<Value>>().await {
                for item in ns_arr {
                    if let (Some(sub), Some(gn), Some(tl)) = (
                        item["Subject"].as_str(),
                        item["GameName"].as_str(),
                        item["TagLine"].as_str(),
                    ) {
                        name_map.insert(sub.to_string(), format!("{}#{}", gn, tl));
                    }
                }
            }
        }
    }

    let mut is_self_leader = false;
    let mut members = Vec::with_capacity(raw_members.len());

    for m in raw_members {
        let puuid = m["Subject"].as_str().unwrap_or("").to_string();
        let is_leader = m["IsOwner"].as_bool().unwrap_or(false)
            || m["IsModerator"].as_bool().unwrap_or(false);
        if puuid == tokens.puuid {
            is_self_leader = is_leader;
        }
        let is_ready = m["IsReady"].as_bool().unwrap_or(false);
        let identity = &m["PlayerIdentity"];
        let player_card_id = identity["PlayerCardID"].as_str().unwrap_or("").to_string();
        let level = identity["AccountLevel"].as_u64().unwrap_or(0) as u32;
        let incognito = identity["Incognito"].as_bool().unwrap_or(false);
        let tier_id = m["CompetitiveTier"].as_u64().unwrap_or(0) as u32;
        let (rank_tier, rank_division) = tier_id_to_rank(tier_id);

        let ping_ms = m["Pings"]
            .as_array()
            .and_then(|arr| arr.iter().filter_map(|p| p["Ping"].as_u64()).min())
            .map(|v| v as u32);

        let riot_id = name_map
            .get(&puuid)
            .cloned()
            .unwrap_or_else(|| "Player".to_string());

        members.push(PartyMember {
            puuid,
            riot_id,
            player_card_id,
            level,
            is_ready,
            is_leader,
            rank_tier,
            rank_division,
            ping_ms,
            incognito,
        });
    }

    Ok(PartyData {
        in_party: true,
        party_id,
        state,
        queue_id,
        accessibility,
        invite_code,
        is_leader: is_self_leader,
        self_puuid: tokens.puuid,
        members,
    })
}

/// Perform party actions: queue, accessibility, start_queue, leave_queue, ready, invite, join_code
pub async fn party_action(
    profile_id: Option<&str>,
    fallback_region: Option<&str>,
    action: &str,
    value: Option<&str>,
) -> Result<(), String> {
    let (client, tokens, headers, glz_base, _) =
        build_glz_context(profile_id, fallback_region).await?;

    let p_json: Value = client
        .get(format!("{}/parties/v1/players/{}", glz_base, tokens.puuid))
        .headers(headers.clone())
        .send()
        .await
        .map_err(|e| e.to_string())?
        .json()
        .await
        .map_err(|e| e.to_string())?;

    let party_id = p_json["CurrentPartyID"]
        .as_str()
        .ok_or_else(|| "Not currently in a VALORANT party.".to_string())?;

    let val = value.unwrap_or("");
    let resp = match action {
        "queue" => {
            client
                .post(format!("{}/parties/v1/parties/{}/queue", glz_base, party_id))
                .headers(headers)
                .json(&serde_json::json!({ "queueID": val }))
                .send()
                .await
        }
        "accessibility" => {
            client
                .post(format!("{}/parties/v1/parties/{}/accessibility", glz_base, party_id))
                .headers(headers)
                .json(&serde_json::json!({ "accessibility": val }))
                .send()
                .await
        }
        "start_queue" => {
            client
                .post(format!("{}/parties/v1/parties/{}/matchmaking/join", glz_base, party_id))
                .headers(headers)
                .json(&serde_json::json!({}))
                .send()
                .await
        }
        "leave_queue" => {
            client
                .post(format!("{}/parties/v1/parties/{}/matchmaking/leave", glz_base, party_id))
                .headers(headers)
                .json(&serde_json::json!({}))
                .send()
                .await
        }
        "ready" => {
            client
                .post(format!(
                    "{}/parties/v1/parties/{}/members/{}/setReady",
                    glz_base, party_id, tokens.puuid
                ))
                .headers(headers)
                .json(&serde_json::json!({ "ready": val == "true" }))
                .send()
                .await
        }
        "invite" => {
            let parts: Vec<&str> = val.splitn(2, '#').collect();
            if parts.len() != 2 {
                return Err("Use Name#Tag format to invite.".to_string());
            }
            let enc_name = urlencoding::encode(parts[0].trim());
            let enc_tag = urlencoding::encode(parts[1].trim());
            client
                .post(format!(
                    "{}/parties/v1/parties/{}/invites/name/{}/tag/{}",
                    glz_base, party_id, enc_name, enc_tag
                ))
                .headers(headers)
                .json(&serde_json::json!({}))
                .send()
                .await
        }
        "join_code" => {
            let enc_code = urlencoding::encode(val.trim());
            client
                .post(format!(
                    "{}/parties/v1/players/joinbycode/{}",
                    glz_base,
                    enc_code
                ))
                .headers(headers)
                .json(&serde_json::json!({}))
                .send()
                .await
        }
        "generate_code" => {
            client
                .post(format!("{}/parties/v1/parties/{}/invitecode", glz_base, party_id))
                .headers(headers)
                .json(&serde_json::json!({}))
                .send()
                .await
        }
        "disable_code" => {
            client
                .delete(format!("{}/parties/v1/parties/{}/invitecode", glz_base, party_id))
                .headers(headers)
                .send()
                .await
        }
        _ => return Err(format!("Unknown party action: {}", action)),
    }
    .map_err(|e| format!("Party request failed: {}", e))?;

    if !resp.status().is_success() {
        let status = resp.status();
        let body = resp.text().await.unwrap_or_default();
        return Err(format!("Riot party error ({}): {}", status, body));
    }
    Ok(())
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LeaderboardPlayer {
    pub rank: u32,
    #[serde(rename = "gameName")]
    pub game_name: String,
    #[serde(rename = "tagLine")]
    pub tag_line: String,
    pub rr: u32,
    pub wins: u32,
    pub anonymized: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LeaderboardData {
    #[serde(rename = "totalPlayers")]
    pub total_players: u32,
    #[serde(rename = "radiantThreshold")]
    pub radiant_threshold: u32,
    pub players: Vec<LeaderboardPlayer>,
}

/// Fetch regional Radiant/Immortal leaderboard from Riot PD API
pub async fn fetch_leaderboard(
    profile_id: Option<&str>,
    region: &str,
    start_index: u32,
    size: u32,
) -> Result<LeaderboardData, String> {
    let (_client, _tokens, headers, _glz_base, _pd_base) =
        build_glz_context(profile_id, Some(region)).await?;
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|e| e.to_string())?;

    let affinity = region.to_lowercase();
    let lb_shard = match affinity.as_str() {
        "eu" => "eu",
        "kr" => "kr",
        "ap" => "ap",
        _ => "na", // na, br, latam use pd.na.a.pvp.net
    };
    let lb_pd_base = format!("https://pd.{}.a.pvp.net", lb_shard);
    let shared_base = format!("https://shared.{}.a.pvp.net", lb_shard);

    // 1) Try Riot's live content-service for the exact active Act UUID
    let mut candidate_seasons: Vec<String> = Vec::new();
    if let Ok(c_resp) = client
        .get(format!("{}/content-service/v3/content", shared_base))
        .headers(headers.clone())
        .send()
        .await
    {
        if let Ok(c_json) = c_resp.json::<Value>().await {
            if let Some(seasons) = c_json["Seasons"].as_array() {
                for s in seasons {
                    if s["Type"].as_str() == Some("act") && s["IsActive"].as_bool() == Some(true) {
                        if let Some(id) = s["ID"].as_str() {
                            candidate_seasons.push(id.to_string());
                        }
                    }
                }
            }
        }
    }

    // 2) Fallback: recent Acts from valorant-api.com/v1/seasons (take 15 to skip future 2027+ placeholders)
    if let Ok(s_resp) = client
        .get("https://valorant-api.com/v1/seasons")
        .send()
        .await
    {
        if let Ok(s_json) = s_resp.json::<Value>().await {
            if let Some(arr) = s_json["data"].as_array() {
                let mut acts: Vec<(String, String)> = arr
                    .iter()
                    .filter(|s| s["type"].as_str() == Some("EAresSeasonType::Act"))
                    .filter_map(|s| {
                        Some((
                            s["startTime"].as_str()?.to_string(),
                            s["uuid"].as_str()?.to_string(),
                        ))
                    })
                    .collect();
                acts.sort_by(|a, b| b.0.cmp(&a.0));
                for (_, uuid) in acts.into_iter().take(15) {
                    if !candidate_seasons.contains(&uuid) {
                        candidate_seasons.push(uuid);
                    }
                }
            }
        }
    }
    if candidate_seasons.is_empty() {
        candidate_seasons.push("d816f426-48ea-f052-117f-9697a155b319".to_string());
    }

    let mut json = Value::Null;
    for season_id in &candidate_seasons {
        let url = format!(
            "{}/mmr/v1/leaderboards/affinity/{}/queue/competitive/season/{}?startIndex={}&size={}",
            lb_pd_base, affinity, season_id, start_index, size
        );
        if let Ok(resp) = client.get(&url).headers(headers.clone()).send().await {
            if let Ok(val) = resp.json::<Value>().await {
                if val["Players"].as_array().map(|a| !a.is_empty()).unwrap_or(false) {
                    json = val;
                    break;
                }
                if json.is_null() {
                    json = val;
                }
            }
        }
    }
    if json.is_null() {
        return Err("Failed to fetch leaderboard from Riot PD".to_string());
    }

    let total_players = json["totalPlayers"].as_u64().unwrap_or(15000) as u32;
    let radiant_threshold = json["tierDetails"]["27"]["rankedRatingThreshold"]
        .as_u64()
        .unwrap_or(300) as u32;

    let mut players = Vec::new();
    if let Some(arr) = json["Players"].as_array() {
        for p in arr {
            let rank = p["leaderboardRank"].as_u64().unwrap_or(0) as u32;
            let anonymized = p["IsAnonymized"].as_bool().unwrap_or(false);
            let game_name = if anonymized {
                "Anon".to_string()
            } else {
                p["gameName"].as_str().unwrap_or("Anon").to_string()
            };
            let tag_line = if anonymized {
                String::new()
            } else {
                p["tagLine"].as_str().unwrap_or("").to_string()
            };
            let rr = p["rankedRating"].as_u64().unwrap_or(0) as u32;
            let wins = p["numberOfWins"].as_u64().unwrap_or(0) as u32;
            players.push(LeaderboardPlayer {
                rank,
                game_name,
                tag_line,
                rr,
                wins,
                anonymized,
            });
        }
    }

    Ok(LeaderboardData {
        total_players,
        radiant_threshold,
        players,
    })
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MatchDetailPlayer {
    pub puuid: String,
    #[serde(rename = "riotId")]
    pub riot_id: String,
    #[serde(rename = "agentId")]
    pub agent_id: String,
    #[serde(rename = "teamId")]
    pub team_id: String,
    #[serde(rename = "partyId")]
    pub party_id: String,
    pub kills: u32,
    pub deaths: u32,
    pub assists: u32,
    pub score: u32,
    #[serde(rename = "rankTier")]
    pub rank_tier: u32,
    pub level: u32,
    #[serde(rename = "roundsPlayed")]
    pub rounds_played: u32,
    pub acs: u32,
    pub adr: f32,
    #[serde(rename = "hsPct")]
    pub hs_pct: u32,
    #[serde(rename = "kastPct")]
    pub kast_pct: u32,
    pub fk: u32,
    pub fd: u32,
    #[serde(rename = "totalDamage")]
    pub total_damage: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MatchRoundKill {
    #[serde(rename = "timeMs")]
    pub time_ms: u64,
    #[serde(rename = "killerPuuid")]
    pub killer_puuid: String,
    #[serde(rename = "victimPuuid")]
    pub victim_puuid: String,
    #[serde(rename = "weaponId")]
    pub weapon_id: String,
    #[serde(rename = "killerX")]
    pub killer_x: f32,
    #[serde(rename = "killerY")]
    pub killer_y: f32,
    #[serde(rename = "victimX")]
    pub victim_x: f32,
    #[serde(rename = "victimY")]
    pub victim_y: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MatchRoundEconomy {
    pub puuid: String,
    #[serde(rename = "weaponId")]
    pub weapon_id: String,
    #[serde(rename = "loadoutValue")]
    pub loadout_value: u32,
    pub remaining: u32,
    pub spent: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MatchRoundData {
    #[serde(rename = "roundNum")]
    pub round_num: u32,
    #[serde(rename = "roundResult")]
    pub round_result: String,
    #[serde(rename = "winningTeam")]
    pub winning_team: String,
    pub kills: Vec<MatchRoundKill>,
    pub economies: Vec<MatchRoundEconomy>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MatchDetailsData {
    #[serde(rename = "matchId")]
    pub match_id: String,
    #[serde(rename = "gameLengthMillis")]
    pub game_length_millis: u64,
    pub players: Vec<MatchDetailPlayer>,
    pub rounds: Vec<MatchRoundData>,
}

/// Fetch full 10-player scoreboard for a completed match
pub async fn fetch_match_details(
    profile_id: Option<&str>,
    match_id: &str,
    fallback_region: Option<&str>,
) -> Result<MatchDetailsData, String> {
    static MATCH_DETAILS_CACHE: std::sync::OnceLock<
        tokio::sync::Mutex<std::collections::HashMap<String, MatchDetailsData>>,
    > = std::sync::OnceLock::new();
    let details_cache = MATCH_DETAILS_CACHE
        .get_or_init(|| tokio::sync::Mutex::new(std::collections::HashMap::new()));
    {
        let guard = details_cache.lock().await;
        if let Some(cached) = guard.get(match_id) {
            return Ok(cached.clone());
        }
    }

    let (client, _tokens, headers, _glz_base, pd_base) =
        build_glz_context(profile_id, fallback_region).await?;

    let json: Value = client
        .get(format!("{}/match-details/v1/matches/{}", pd_base, match_id))
        .headers(headers.clone())
        .send()
        .await
        .map_err(|e| format!("Failed to fetch match details: {}", e))?
        .json()
        .await
        .map_err(|e| format!("Invalid match details JSON: {}", e))?;

    let mut name_map = std::collections::HashMap::<String, String>::new();
    if let Some(arr) = json["players"].as_array() {
        let puuids: Vec<&str> = arr.iter().filter_map(|p| p["subject"].as_str()).collect();
        if !puuids.is_empty() {
            if let Ok(ns_resp) = client
                .put(format!("{}/name-service/v2/players", pd_base))
                .headers(headers)
                .json(&puuids)
                .send()
                .await
            {
                if let Ok(ns_arr) = ns_resp.json::<Vec<Value>>().await {
                    for item in ns_arr {
                        if let (Some(sub), Some(gn), Some(tl)) = (
                            item["Subject"].as_str(),
                            item["GameName"].as_str(),
                            item["TagLine"].as_str(),
                        ) {
                            if !gn.is_empty() {
                                let full = if tl.is_empty() {
                                    gn.to_string()
                                } else {
                                    format!("{}#{}", gn, tl)
                                };
                                name_map.insert(sub.to_string(), full);
                            }
                        }
                    }
                }
            }
        }
    }

    let mut dmg_map = std::collections::HashMap::<String, u32>::new();
    let mut hs_map = std::collections::HashMap::<String, (u32, u32)>::new();
    let mut fk_map = std::collections::HashMap::<String, u32>::new();
    let mut fd_map = std::collections::HashMap::<String, u32>::new();
    let mut kast_map = std::collections::HashMap::<String, u32>::new();
    let mut rounds = Vec::new();

    if let Some(round_arr) = json["roundResults"].as_array() {
        for r in round_arr {
            let round_num = r["roundNum"].as_u64().unwrap_or(0) as u32 + 1;
            let round_result = r["roundResult"].as_str().unwrap_or("Round").to_string();
            let winning_team = r["winningTeam"].as_str().unwrap_or("").to_string();
            let mut round_kills = Vec::new();
            let mut round_economies = Vec::new();
            let mut round_assistants = std::collections::HashSet::<String>::new();
            let mut round_killers = std::collections::HashSet::<String>::new();
            let mut round_victims = std::collections::HashSet::<String>::new();
            let mut round_participants = Vec::<String>::new();

            if let Some(pstats) = r["playerStats"].as_array() {
                for ps in pstats {
                    let sub = ps["subject"].as_str().unwrap_or("").to_string();
                    if !sub.is_empty() {
                        round_participants.push(sub.clone());
                    }
                    if let Some(dmgs) = ps["damage"].as_array() {
                        for d in dmgs {
                            let val = d["damage"].as_u64().unwrap_or(0) as u32;
                            *dmg_map.entry(sub.clone()).or_insert(0) += val;
                            let hs = d["headshots"].as_u64().unwrap_or(0) as u32;
                            let bs = d["bodyshots"].as_u64().unwrap_or(0) as u32;
                            let ls = d["legshots"].as_u64().unwrap_or(0) as u32;
                            let entry = hs_map.entry(sub.clone()).or_insert((0, 0));
                            entry.0 += hs;
                            entry.1 += hs + bs + ls;
                        }
                    }
                    if let Some(econ) = ps["economy"].as_object() {
                        round_economies.push(MatchRoundEconomy {
                            puuid: sub.clone(),
                            weapon_id: econ.get("weapon").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                            loadout_value: econ.get("loadoutValue").and_then(|v| v.as_u64()).unwrap_or(0) as u32,
                            remaining: econ.get("remaining").and_then(|v| v.as_u64()).unwrap_or(0) as u32,
                            spent: econ.get("spent").and_then(|v| v.as_u64()).unwrap_or(0) as u32,
                        });
                    }
                    if let Some(kills_arr) = ps["kills"].as_array() {
                        for k in kills_arr {
                            let killer = k["killer"].as_str().unwrap_or("").to_string();
                            let victim = k["victim"].as_str().unwrap_or("").to_string();
                            let time_ms = k["roundTime"]
                                .as_u64()
                                .or_else(|| k["timeSinceRoundStartMillis"].as_u64())
                                .unwrap_or(0);
                            let weapon_id = k["finishingDamage"]["damageItem"].as_str().unwrap_or("").to_string();
                            let vx = k["victimLocation"]["x"].as_f64().unwrap_or(0.0) as f32;
                            let vy = k["victimLocation"]["y"].as_f64().unwrap_or(0.0) as f32;
                            let mut kx = 0.0_f32;
                            let mut ky = 0.0_f32;
                            if let Some(plocs) = k["playerLocations"].as_array() {
                                if let Some(kloc) = plocs.iter().find(|pl| pl["subject"].as_str() == Some(killer.as_str())) {
                                    kx = kloc["location"]["x"].as_f64().unwrap_or(0.0) as f32;
                                    ky = kloc["location"]["y"].as_f64().unwrap_or(0.0) as f32;
                                }
                            }
                            if !killer.is_empty() {
                                round_killers.insert(killer.clone());
                            }
                            if !victim.is_empty() {
                                round_victims.insert(victim.clone());
                            }
                            if let Some(assts) = k["assistants"].as_array() {
                                for a in assts {
                                    if let Some(ap) = a.as_str() {
                                        round_assistants.insert(ap.to_string());
                                    }
                                }
                            }
                            round_kills.push(MatchRoundKill {
                                time_ms,
                                killer_puuid: killer,
                                victim_puuid: victim,
                                weapon_id,
                                killer_x: kx,
                                killer_y: ky,
                                victim_x: vx,
                                victim_y: vy,
                            });
                        }
                    }
                }
            }

            round_kills.sort_by_key(|k| k.time_ms);
            if let Some(first) = round_kills.first() {
                if !first.killer_puuid.is_empty() {
                    *fk_map.entry(first.killer_puuid.clone()).or_insert(0) += 1;
                }
                if !first.victim_puuid.is_empty() {
                    *fd_map.entry(first.victim_puuid.clone()).or_insert(0) += 1;
                }
            }
            for sub in round_participants {
                if round_killers.contains(&sub) || round_assistants.contains(&sub) || !round_victims.contains(&sub) {
                    *kast_map.entry(sub).or_insert(0) += 1;
                }
            }

            rounds.push(MatchRoundData {
                round_num,
                round_result,
                winning_team,
                kills: round_kills,
                economies: round_economies,
            });
        }
    }

    let total_rounds = rounds.len().max(1) as u32;
    let game_length_millis = json["matchInfo"]["gameLengthMillis"].as_u64().unwrap_or(0);

    let mut players = Vec::new();
    if let Some(arr) = json["players"].as_array() {
        for p in arr {
            let puuid = p["subject"].as_str().unwrap_or("").to_string();
            let gn = p["gameName"].as_str().unwrap_or("").trim();
            let tl = p["tagLine"].as_str().unwrap_or("").trim();
            let riot_id = if !gn.is_empty() {
                if tl.is_empty() {
                    gn.to_string()
                } else {
                    format!("{}#{}", gn, tl)
                }
            } else {
                name_map
                    .get(&puuid)
                    .cloned()
                    .unwrap_or_else(|| "Player".to_string())
            };
            let agent_id = p["characterId"].as_str().unwrap_or("").to_string();
            let team_id = p["teamId"].as_str().unwrap_or("Blue").to_string();
            let party_id = p["partyId"].as_str().unwrap_or("").to_string();
            let stats = &p["stats"];
            let score = stats["score"].as_u64().unwrap_or(0) as u32;
            let rp = (stats["roundsPlayed"].as_u64().unwrap_or(total_rounds as u64) as u32).max(1);
            let total_damage = *dmg_map.get(&puuid).unwrap_or(&0);
            let (hs, shots) = *hs_map.get(&puuid).unwrap_or(&(0, 0));
            let hs_pct = if shots > 0 { (hs * 100) / shots } else { 0 };
            let kast_rounds = *kast_map.get(&puuid).unwrap_or(&0);
            let kast_pct = ((kast_rounds * 100) / rp).min(100);
            players.push(MatchDetailPlayer {
                puuid: puuid.clone(),
                riot_id,
                agent_id,
                team_id,
                party_id,
                kills: stats["kills"].as_u64().unwrap_or(0) as u32,
                deaths: stats["deaths"].as_u64().unwrap_or(0) as u32,
                assists: stats["assists"].as_u64().unwrap_or(0) as u32,
                score,
                rank_tier: p["competitiveTier"].as_u64().unwrap_or(0) as u32,
                level: p["accountLevel"].as_u64().unwrap_or(0) as u32,
                rounds_played: rp,
                acs: score / rp,
                adr: (total_damage as f32) / (rp as f32),
                hs_pct,
                kast_pct,
                fk: *fk_map.get(&puuid).unwrap_or(&0),
                fd: *fd_map.get(&puuid).unwrap_or(&0),
                total_damage,
            });
        }
    }

    players.sort_by(|a, b| b.score.cmp(&a.score));

    let data = MatchDetailsData {
        match_id: match_id.to_string(),
        game_length_millis,
        players,
        rounds,
    };
    {
        let mut guard = details_cache.lock().await;
        if guard.len() > 200 {
            guard.clear();
        }
        guard.insert(match_id.to_string(), data.clone());
    }
    Ok(data)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BattlepassProgress {
    #[serde(rename = "contractId")]
    pub contract_id: String,
    pub tier: u32,
    #[serde(rename = "xpTowardsNext")]
    pub xp_towards_next: u32,
}

/// Fetch live Battlepass tier & XP from Riot Contracts API
pub async fn fetch_battlepass(
    profile_id: Option<&str>,
    fallback_region: Option<&str>,
) -> Result<BattlepassProgress, String> {
    let (client, tokens, headers, _glz_base, pd_base) =
        build_glz_context(profile_id, fallback_region).await?;

    let json: Value = client
        .get(format!("{}/contracts/v1/contracts/{}", pd_base, tokens.puuid))
        .headers(headers)
        .send()
        .await
        .map_err(|e| format!("Failed to fetch contracts: {}", e))?
        .json()
        .await
        .map_err(|e| format!("Invalid contracts JSON: {}", e))?;

    let mut best_contract_id = String::new();
    let mut best_tier = 0u32;
    let mut best_xp = 0u32;

    if let Some(arr) = json["Contracts"].as_array() {
        for c in arr {
            let tier = c["ProgressionLevelReached"].as_u64().unwrap_or(0) as u32;
            let xp = c["ProgressionTowardsNextLevel"].as_u64().unwrap_or(0) as u32;
            if tier >= best_tier {
                best_tier = tier;
                best_xp = xp;
                best_contract_id = c["ContractDefinitionID"]
                    .as_str()
                    .unwrap_or("")
                    .to_string();
            }
        }
    }

    Ok(BattlepassProgress {
        contract_id: best_contract_id,
        tier: best_tier,
        xp_towards_next: best_xp,
    })
}
