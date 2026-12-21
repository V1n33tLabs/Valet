# 🔑 Valet

<div align="center">
  <img src="public/valet-banner.png" alt="Valet Banner" width="600" />
  <p><strong>Your Riot accounts, ready at the door.</strong></p>
  <p>A fast, modern VALORANT companion, live match tracker, lineups explorer, store viewer, and Riot account manager for Windows.</p>

  <p>
    <a href="https://github.com/V1n33tLabs/Valet/releases"><img src="https://img.shields.io/github/v/release/V1n33tLabs/Valet?style=for-the-badge&color=ff4655" alt="Release"></a>
    <img src="https://img.shields.io/badge/Platform-Windows-blue?style=for-the-badge" alt="Platform">
    <img src="https://img.shields.io/badge/Vanguard-100%25%20Safe-10b981?style=for-the-badge" alt="Vanguard Safe">
    <img src="https://img.shields.io/badge/Built%20with-Tauri%20v2%20%2B%20Rust-orange?style=for-the-badge" alt="Tauri">
  </p>
</div>

---

## ✨ Features

- ⚡ **Instant Account Switching**: Swap between multiple Riot / VALORANT accounts seamlessly without logging out or re-entering passwords, with single-instance window focus.
- 🎯 **Live Match & In-Game Overlay**:
  - Automatic switch from Lobby & Party to Live Match as soon as a game is found.
  - Real-time party stack indicators, agent role counts, round scores, and Vandal/Phantom quick skins.
  - **Player Scout** drawer with accurate current & career peak ranks, recent performance, rank history, top agents, and match history.
  - **Weapon Loadout Inspector** showing equipped skins, buddies, sprays, and flexes.
  - Toggleable non-focus-stealing **Live Overlay** (`Alt+Shift+D` default, customizable).
- 📈 **MMR Checker & AI Overview**: Hidden-MMR verdict with gauge and estimated MMR rank, RR chart, performance vs lobby, and a deeper AI breakdown of your recent games (ACS/ADR/HS/KAST, agent & map pools, strengths and leaks).
- 🗺️ **Lineups & Setups**: Interactive map & agent lineups with step-by-step images and video playback.
- 📊 **Match History & Player Search**: Full match breakdowns (scoreboard, performance, economy, round timeline) and Riot ID lookup.
- 🛒 **Daily Store & Night Market**: View daily weapon skins, bundles, and accessories with full previews.
- 🏆 **Progression, Missions & Battlepass**: Track daily/weekly missions, XP progress, and battlepass tiers.
- 💬 **Friends & Discord Rich Presence**: Live Riot friends list and customizable Discord RPC (`Browsing Valet`, `In Lobby`, `In Queue`, or `In Match`) with a **Download Valet** button.
- 🎨 **Themes & Auto-Updater**: Persistent custom themes, Performance Mode, and built-in GitHub release updater.
- 🛡️ **100% Vanguard Safe**: Operates strictly via local Riot Client protocols and official client APIs—no game hooks, memory tampering, or injection.

---

## 📥 Installation

Download the latest release from the [**Releases**](https://github.com/V1n33tLabs/Valet/releases) page:

| File | Type | Description |
|---|---|---|
| `Valet_3.3.0_x64-setup.exe` | **Installer (Recommended)** | NSIS setup installer that adds desktop & Start Menu shortcuts |
| `Valet_3.3.0_x64_en-US.msi` | **MSI Package** | Windows Installer package |
| `Valet.exe` | **Portable** | Standalone executable, run anywhere without installation |

---

## 🎮 How It Works

1. **Importing an Account**:
   - Open Riot Client and sign into your Riot account normally (make sure **"Stay signed in"** is checked).
   - In **Valet**, click **`+` → "Import Currently Signed-In Account"**.
   - Valet captures your session details and retrieves your rank, level, wallet, and player card.
2. **Adding More Accounts**:
   - In **Valet**, click **`+` → "Sign In to New Account"** to safely sign into another Riot account.
3. **Switching**:
   - Click **"Switch"** on any account card to swap active credentials and launch VALORANT directly into that profile.

---

## 🛠️ Tech Stack

- **Backend**: Rust + [Tauri v2](https://tauri.app/)
- **Frontend**: React 19, TypeScript, Tailwind CSS v4, Framer Motion, Lucide Icons
- **APIs**: Local Riot Client Lockfile protocol + Riot Games Private API

---

## 👤 Credits

Built with ❤️ by **Vineet Shah** ([@V1n33tLabs](https://github.com/V1n33tLabs)).

---

## ⚖️ Disclaimer

Valet isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games, and all associated properties are trademarks or registered trademarks of Riot Games, Inc.
