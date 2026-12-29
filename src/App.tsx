import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { TitleBar, type TopMode } from "./components/TitleBar";
import { Sidebar, type AppView } from "./components/Sidebar";
import { DashboardView } from "./views/DashboardView";
import { AccountsView } from "./views/AccountsView";
import { LiveMatchView } from "./views/LiveMatchView";
import { MatchHistoryView } from "./views/MatchHistoryView";
import { MmrCheckerView } from "./views/MmrCheckerView";
import { LoadoutView } from "./views/LoadoutView";
import { ShopView } from "./views/ShopView";
import { StrategiesView } from "./views/StrategiesView";
import { LineupsView } from "./views/LineupsView";
import { DeathReviewView } from "./views/DeathReviewView";
import { DeathCardPopup } from "./components/DeathCardPopup";
import { FriendsView } from "./views/FriendsView";
import {
  AiAnalysisView,
  ProgressionView,
  PlayerSearchView,
  MemoView,
  ActivityView,
  LeaderboardView,
  DiscordView,
  loadDiscordRpcSettings,
} from "./views/CompanionExtrasViews";
import type { LiveMatchData, PartyData, MatchHistoryEntry } from "./types/account";
import { formatQueueName, resolveAgent, resolveMapAsset } from "./utils/matchHelpers";
import { getRankIconUrl, getRankLabel } from "./utils/rankHelpers";
import { SettingsView } from "./views/SettingsView";
import { AddAccountModal } from "./components/AddAccountModal";
import { AmbientBackground } from "./components/AmbientBackground";
import { useAccountStore } from "./hooks/useAccountStore";
import { useUpdateChecker } from "./hooks/useUpdateChecker";
import { invoke } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import { Download, Sparkles } from "lucide-react";
import type { FetchedAccountData } from "./types/account";

export function App() {
  const [topMode, setTopMode] = useState<TopMode>("companion");
  const [view, setView] = useState<AppView>("dashboard");
  const [deathReviewMatch, setDeathReviewMatch] = useState<MatchHistoryEntry | null>(null);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [launchingId, setLaunchingId] = useState<string | null>(null);
  const [downloadingUpdate, setDownloadingUpdate] = useState(false);
  const [skippedVersion, setSkippedVersion] = useState(
    () => localStorage.getItem("valet_skipped_version") || ""
  );
  const [toast, setToast] = useState<{ msg: string; error?: boolean } | null>(null);

  const {
    accounts,
    activeId,
    riotClientPath,
    setRiotClientPath,
    upsertCapturedAccount,
    removeAccount,
    updateAccount,
    setActive,
    moveAccount,
    reorderAccounts,
  } = useAccountStore();

  const activeAccount =
    accounts.find((a) => a.id === activeId) ?? accounts[0] ?? null;

  const update = useUpdateChecker();

  const showToast = (msg: string, error = false) => {
    setToast({ msg, error });
    setTimeout(() => setToast(null), 4000);
  };

  const handleInstallUpdate = async () => {
    if (!update.downloadUrl || !update.downloadSha256 || downloadingUpdate) return;
    setDownloadingUpdate(true);
    try {
      await invoke("download_and_install_update", {
        url: update.downloadUrl,
        expectedSha256: update.downloadSha256,
      });
      showToast("Update downloaded. Valet will now restart to finish updating.");
    } catch (err) {
      showToast(
        typeof err === "string" ? err : "Could not install the update automatically.",
        true
      );
      if (update.releaseUrl) openUrl(update.releaseUrl);
    } finally {
      setDownloadingUpdate(false);
    }
  };

  const handleLaunch = async (id: string) => {
    const acc = accounts.find(a => a.id === id);
    if (!acc) return;
    if (!acc.profileId) {
      showToast("This account has no saved Riot session. Remove it and re-add via Add Account.", true);
      return;
    }

    setActive(id);
    setLaunchingId(id);
    try {
      const msg = await invoke<string>("launch_account", {
        profileId: acc.profileId,
        customPath: riotClientPath || null,
      });
      showToast(msg);
    } catch (err) {
      showToast(typeof err === "string" ? err : String(err), true);
    } finally {
      setLaunchingId(null);
    }
  };


  // A transient Riot failure (429 from refreshing 10 accounts at once, a
  // network blip) must never flag an account as session-expired. Backend
  // marks those TEMPORARY; real expiry is confirmed with one retry first.
  const isRealExpiryError = (err: unknown) => {
    const msg = String(err ?? "").toLowerCase();
    if (msg.includes("temporary")) return false;
    return (
      msg.includes("401") ||
      msg.includes("unauthorized") ||
      msg.includes("expired") ||
      msg.includes("no saved session") ||
      msg.includes("could not decrypt") ||
      msg.includes("invalid token") ||
      msg.includes("re-capture") ||
      msg.includes("sign in again")
    );
  };

  const refreshWithRetry = async (acc: { profileId?: string; region?: string }) => {
    try {
      return await invoke<FetchedAccountData>("refresh_account_stats", {
        profileId: acc.profileId,
        fallbackRegion: acc.region ?? null,
      });
    } catch (err) {
      await new Promise((r) => setTimeout(r, 3000));
      return invoke<FetchedAccountData>("refresh_account_stats", {
        profileId: acc.profileId,
        fallbackRegion: acc.region ?? null,
      });
    }
  };

  const didAutoRefreshRef = useRef(false);

  useEffect(() => {
    if (didAutoRefreshRef.current || accounts.length === 0) return;
    didAutoRefreshRef.current = true;
    // Stagger in batches of 3: firing all accounts at Riot auth at once
    // rate-limits some of them, which used to surface as false expiries.
    const queue = accounts.filter((acc) => acc.profileId);
    queue.forEach((acc, i) => {
      setTimeout(() => {
      refreshWithRetry(acc)
        .then((data) => {
          updateAccount(acc.id, {
            riotId: data.riotId,
            puuid: data.puuid,
            region: data.region,
            shard: data.shard,
            sessionExpired: false,
            overview: {
              level: data.level,
              xpProgress: data.xpProgress,
              rank: data.rank,
              vpBalance: data.vpBalance,
              radianiteBalance: data.radianiteBalance,
              kingdomCredits: data.kingdomCredits,
              playerCardUrl: data.playerCardUrl,
            },
          });
        })
        .catch((err) => {
          if (isRealExpiryError(err)) {
            updateAccount(acc.id, { sessionExpired: true });
          }
        });
      }, Math.floor(i / 3) * 1200);
    });
  }, [accounts]);

  const handleRefresh = async (id: string) => {
    const acc = accounts.find(a => a.id === id);
    if (!acc?.profileId) {
      showToast("No saved session for this account. Re-add it via Add Account.", true);
      return;
    }

    try {
      const data = await refreshWithRetry(acc);
      updateAccount(id, {
        riotId: data.riotId,
        puuid: data.puuid,
        region: data.region,
        shard: data.shard,
        sessionExpired: false,
        overview: {
          level: data.level,
          xpProgress: data.xpProgress,
          rank: data.rank,
          vpBalance: data.vpBalance,
          radianiteBalance: data.radianiteBalance,
          kingdomCredits: data.kingdomCredits,
          playerCardUrl: data.playerCardUrl,
        },
      });
      showToast(`Updated stats for ${data.riotId}`);
    } catch (err) {
      if (isRealExpiryError(err)) {
        updateAccount(id, { sessionExpired: true });
        showToast(`Session expired for ${acc.riotId ?? acc.displayName}. Click Sign In on the card to reconnect.`, true);
      } else {
        showToast(`Could not refresh ${acc.riotId ?? acc.displayName} right now. Try again.`, true);
      }
    }
  };

  const handleRemove = async (id: string) => {
    const acc = accounts.find(a => a.id === id);
    if (acc?.profileId) {
      await invoke("delete_account_profile", { profileId: acc.profileId }).catch(() => {});
    }
    removeAccount(id);
  };

  // Live Discord Rich Presence background sync loop
  useEffect(() => {
    let matchStartEpoch: number | null = null;
    let lastMatchKey = "";

    const syncDiscordPresence = async () => {
      const cfg = loadDiscordRpcSettings();
      if (!cfg.enabled || !activeAccount?.profileId) {
        await invoke("set_discord_presence", {
          enabled: false,
          details: "",
          state: "",
        }).catch(() => {});
        return;
      }

      try {
        const valRunning = await invoke<boolean>("is_valorant_running").catch(() => false);

        const rankTier = activeAccount.overview?.rank?.tier ?? "Unranked";
        const rankDiv = activeAccount.overview?.rank?.division ?? 0;
        const peakTier = activeAccount.overview?.rank?.peakTier ?? rankTier;
        const level = activeAccount.overview?.level ?? 0;
        const rankLabel = getRankLabel(rankTier, rankDiv);
        const rankIcon = rankTier !== "Unranked" ? getRankIconUrl(rankTier, rankDiv) : null;

        if (!valRunning) {
          lastMatchKey = "";
          matchStartEpoch = null;
          if (!cfg.showInLobby) {
            await invoke("set_discord_presence", { enabled: false, details: "", state: "" }).catch(() => {});
            return;
          }
          const browseState = [
            cfg.rank ? rankLabel : null,
            cfg.accountLevel && level > 0 ? `Lvl ${level}` : null,
            "VALORANT Companion",
          ]
            .filter(Boolean)
            .join(" • ");

          await invoke("set_discord_presence", {
            enabled: true,
            details: "Browsing Valet",
            state: browseState || "Using Valet",
            largeImage: null,
            largeText: "Valet",
            smallImage: cfg.rank ? rankIcon : null,
            smallText: rankLabel,
            startTimestamp: null,
          }).catch(() => {});
          return;
        }

        const lm = await invoke<LiveMatchData>("fetch_live_match", {
          profileId: activeAccount.profileId,
          fallbackRegion: activeAccount.region ?? null,
        }).catch(() => null);

        if (lm && lm.phase !== "none") {
          const matchKey = `${lm.phase}-${lm.mapId}`;
          if (matchKey !== lastMatchKey) {
            lastMatchKey = matchKey;
            matchStartEpoch = Math.floor(Date.now() / 1000);
          }
          const mapAsset = await resolveMapAsset(lm.mapId);
          const selfPlayer = lm.players.find((p) => p.puuid === activeAccount.puuid);
          const agent = selfPlayer?.agentId ? await resolveAgent(selfPlayer.agentId) : null;
          const modeLabel = formatQueueName(lm.queueId);
          const scoreStr =
            lm.phase === "ingame" && lm.allyScore != null && lm.enemyScore != null
              ? ` (${lm.allyScore} - ${lm.enemyScore})`
              : "";
          const details =
            lm.phase === "pregame"
              ? `Agent Select • ${mapAsset.name}`
              : `${cfg.gameMode ? modeLabel : "In Match"} • ${mapAsset.name}${scoreStr}`;

          const state = [
            cfg.rank ? rankLabel : null,
            cfg.peakRank ? `Peak: ${peakTier}` : null,
            cfg.accountLevel && level > 0 ? `Lvl ${level}` : null,
            cfg.partySize ? "In Match" : null,
          ]
            .filter(Boolean)
            .join(" • ");

          const largeImg =
            cfg.agent && cfg.agentMain && agent?.iconUrl
              ? agent.iconUrl
              : cfg.mapImage && (mapAsset.splashUrl || mapAsset.listViewUrl)
              ? mapAsset.splashUrl || mapAsset.listViewUrl
              : null;

          const smallImg =
            cfg.agent && !cfg.agentMain && agent?.iconUrl
              ? agent.iconUrl
              : cfg.rank
              ? rankIcon
              : null;

          await invoke("set_discord_presence", {
            enabled: true,
            details,
            state: state || "Playing VALORANT",
            largeImage: largeImg,
            largeText: mapAsset.name,
            smallImage: smallImg,
            smallText: cfg.agent && agent ? agent.name : rankLabel,
            startTimestamp: cfg.elapsedTime ? matchStartEpoch : null,
          }).catch(() => {});
          return;
        }

        lastMatchKey = "";
        matchStartEpoch = null;

        if (!cfg.showInLobby) {
          await invoke("set_discord_presence", { enabled: false, details: "", state: "" }).catch(() => {});
          return;
        }

        const party = await invoke<PartyData>("fetch_party_lobby", {
          profileId: activeAccount.profileId,
          fallbackRegion: activeAccount.region ?? null,
        }).catch(() => null);

        if (!party) {
          const browseState = [
            cfg.rank ? rankLabel : null,
            cfg.accountLevel && level > 0 ? `Lvl ${level}` : null,
            "VALORANT Companion",
          ]
            .filter(Boolean)
            .join(" • ");

          await invoke("set_discord_presence", {
            enabled: true,
            details: "Browsing Valet",
            state: browseState || "Using Valet",
            largeImage: null,
            largeText: "Valet",
            smallImage: cfg.rank ? rankIcon : null,
            smallText: rankLabel,
            startTimestamp: null,
          }).catch(() => {});
          return;
        }

        const inQueue = party.state === "MATCHMAKING";
        const qName = formatQueueName(party.queueId);
        const details = inQueue ? `In Queue${cfg.gameMode ? ` • ${qName}` : ""}` : "In Lobby";
        const partyText =
          party.members.length > 1 ? `Party (${party.members.length}/5)` : "Solo";
        const state = [
          cfg.rank ? rankLabel : null,
          cfg.peakRank ? `Peak: ${peakTier}` : null,
          cfg.accountLevel && level > 0 ? `Lvl ${level}` : null,
          cfg.partySize ? partyText : null,
        ]
          .filter(Boolean)
          .join(" • ");

        await invoke("set_discord_presence", {
          enabled: true,
          details,
          state: state || "VALORANT Menus",
          largeImage: null,
          largeText: "Valet",
          smallImage: cfg.rank ? rankIcon : null,
          smallText: rankLabel,
          startTimestamp: null,
        }).catch(() => {});
      } catch {
        // ignore background RPC errors
      }
    };

    syncDiscordPresence();
    const timer = setInterval(syncDiscordPresence, 15000);
    window.addEventListener("valet-discord-settings-changed", syncDiscordPresence);
    window.addEventListener("focus", syncDiscordPresence);
    document.addEventListener("visibilitychange", syncDiscordPresence);
    return () => {
      clearInterval(timer);
      window.removeEventListener("valet-discord-settings-changed", syncDiscordPresence);
      window.removeEventListener("focus", syncDiscordPresence);
      document.removeEventListener("visibilitychange", syncDiscordPresence);
    };
  }, [activeAccount?.id, activeAccount?.profileId, activeAccount?.overview?.level]);

  const pageTitleMap: Record<AppView, string> = {
    dashboard: "DASHBOARD",
    friends: "FRIENDS",
    live: "LIVE MATCH",
    "ai-analysis": "AI MATCH ANALYSIS",
    "death-review": "DEATH REVIEW",
    progression: "PROGRESSION",
    loadout: "LOADOUT",
    "player-search": "PLAYER SEARCH",
    matches: "MATCH HISTORY",
    mmr: "MMR CHECKER",
    memo: "MEMO",
    activity: "ACTIVITY",
    shop: "SHOP",
    discord: "DISCORD",
    leaderboard: "LEADERBOARD",
    settings: "SETTINGS",
    accounts: "ACCOUNTS",
  };

  const activePageTitle =
    topMode === "strategies"
      ? "STRATEGIES"
      : topMode === "lineups"
      ? "LINEUPS"
      : pageTitleMap[view];

  return (
    <div className="flex flex-col h-screen w-screen overflow-hidden select-none bg-[#08080c] text-[var(--color-text-primary)] relative">
      <AmbientBackground />
      <TitleBar
        topMode={topMode}
        onTopModeChange={setTopMode}
        activePageTitle={activePageTitle}
        onQuickSwitchAccount={() => {
          setTopMode("companion");
          setView("accounts");
        }}
      />

      {/* Floating Update Available Card with Patch Notes */}
      <AnimatePresence>
        {update.updateAvailable &&
          !update.dismissed &&
          update.latestVersion !== skippedVersion && (
            <motion.div
              initial={{ opacity: 0, y: 20, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 20, scale: 0.96 }}
              className="fixed bottom-4 left-4 z-50 w-96 rounded-2xl bg-[#0d0e14] border border-white/15 shadow-2xl p-4 space-y-3"
            >
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-xl bg-[#1a1116] border border-[#ff4655]/30 flex items-center justify-center flex-shrink-0">
                  <Sparkles className="w-4 h-4 text-[#ff4655]" />
                </div>
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-gray-400">
                    UPDATE AVAILABLE
                  </div>
                  <div className="text-xs font-black text-white mt-0.5">
                    VALET {update.latestVersion} is out. You have {update.currentVersion}.
                  </div>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="text-[11px] font-bold text-gray-300">What&apos;s new</div>
                <div className="max-h-36 overflow-y-auto rounded-xl bg-[#090a0f] border border-white/[0.06] p-3 text-xs text-gray-300 whitespace-pre-wrap leading-relaxed">
                  {`Valet v${update.latestVersion} is ready to install.\n\nClick Download to install the latest release, or Later to dismiss.`}
                </div>
              </div>

              <div className="flex items-center justify-between pt-1">
                <div className="flex items-center gap-2">
                  {update.downloadUrl && (
                    <button
                      onClick={handleInstallUpdate}
                      disabled={downloadingUpdate}
                      className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#ff4655] hover:bg-[#e63e4c] text-white text-xs font-bold disabled:opacity-60"
                    >
                      <Download size={12} />
                      <span>{downloadingUpdate ? "Downloading…" : "Download"}</span>
                    </button>
                  )}
                  <button
                    onClick={update.dismiss}
                    className="px-3 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-xs font-semibold text-gray-200"
                  >
                    Later
                  </button>
                </div>
                <button
                  onClick={() => {
                    const ver = update.latestVersion ?? "";
                    localStorage.setItem("valet_skipped_version", ver);
                    setSkippedVersion(ver);
                  }}
                  className="text-[11px] font-semibold text-gray-400 hover:text-white"
                >
                  Skip this version
                </button>
              </div>
            </motion.div>
          )}
      </AnimatePresence>

      <div className="flex flex-1 overflow-hidden relative">
        {topMode === "companion" && (
          <Sidebar
            view={view}
            onViewChange={setView}
            accounts={accounts}
            accountCount={accounts.length}
            activeAccount={activeAccount}
            onSelectAccount={setActive}
          />
        )}

        <main className="flex-1 h-full overflow-hidden relative">
          <AnimatePresence mode="wait">
            <motion.div
              key={topMode === "companion" ? view : topMode}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.14 }}
              className="h-full w-full"
            >
              {topMode === "strategies" ? (
            <StrategiesView />
          ) : topMode === "lineups" ? (
            <LineupsView />
          ) : (
            <div key={view} className="h-full animate-view-enter">
              {view === "dashboard" && (
                <DashboardView
                  accounts={accounts}
                  activeAccount={activeAccount}
                  onLaunch={(acc) => handleLaunch(acc.id)}
                  launchingId={launchingId}
                  onNavigate={setView}
                />
              )}

              {view === "friends" && <FriendsView />}

              {view === "live" && (
                <LiveMatchView accounts={accounts} activeAccount={activeAccount} />
              )}

              {view === "ai-analysis" && (
                <AiAnalysisView accounts={accounts} activeAccount={activeAccount} onCheckMmr={() => setView("mmr")} />
              )}

              {view === "death-review" && (
                <DeathReviewView accounts={accounts} activeAccount={activeAccount} initialMatch={deathReviewMatch} onInitialMatchConsumed={() => setDeathReviewMatch(null)} />
              )}

              {view === "progression" && (
                <ProgressionView accounts={accounts} activeAccount={activeAccount} />
              )}

              {view === "loadout" && (
                <LoadoutView accounts={accounts} activeAccount={activeAccount} />
              )}

              {view === "player-search" && (
                <PlayerSearchView accounts={accounts} activeAccount={activeAccount} />
              )}

              {view === "matches" && (
                <MatchHistoryView accounts={accounts} activeAccount={activeAccount} />
              )}

              {view === "mmr" && (
                <MmrCheckerView accounts={accounts} activeAccount={activeAccount} />
              )}

              {view === "memo" && <MemoView />}


              {view === "activity" && (
                <ActivityView accounts={accounts} activeAccount={activeAccount} />
              )}

              {view === "shop" && (
                <ShopView accounts={accounts} activeAccount={activeAccount} />
              )}

              {view === "discord" && <DiscordView activeAccount={activeAccount} />}

              {view === "leaderboard" && (
                <LeaderboardView accounts={accounts} activeAccount={activeAccount} />
              )}

              {view === "accounts" && (
                <AccountsView
                  accounts={accounts}
                  activeId={activeId}
                  onSelect={setActive}
                  onRemove={handleRemove}
                  onRefresh={handleRefresh}
                  onLaunch={handleLaunch}
                  launchingId={launchingId}
                  onAddAccount={() => setIsAddModalOpen(true)}
                  onMove={moveAccount}
                  onReorder={reorderAccounts}
                  onRelogin={() => setIsAddModalOpen(true)}
                  onUpdate={updateAccount}
                  onNavigateDashboard={() => setView("dashboard")}
                />
              )}

              {view === "settings" && (
                <SettingsView
                  riotClientPath={riotClientPath}
                  onSaveRiotClientPath={setRiotClientPath}
                  updateInfo={update}
                />
              )}
            </div>
          )}
            </motion.div>
          </AnimatePresence>
        </main>

        {/* Toast notification */}
        <AnimatePresence>
          {toast && (
            <motion.div
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 16 }}
              className="fixed bottom-4 right-4 z-50 max-w-sm px-4 py-2.5 rounded-xl text-xs font-medium shadow-lg"
              style={{
                background: toast.error ? "#2b1216" : "#112422",
                border: `1px solid ${toast.error ? "#ff465566" : "#00c8b466"}`,
                color: toast.error ? "#ff8a93" : "#5ef2e2",
              }}
            >
              {toast.msg}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <AddAccountModal
        open={isAddModalOpen}
        onClose={() => setIsAddModalOpen(false)}
        riotClientPath={riotClientPath}
        onCaptured={(profileId, data, nickname) => {
          upsertCapturedAccount(profileId, data, nickname);
          showToast(`Captured ${data.riotId} (${data.region})`);
        }}
      />
      <DeathCardPopup
        activeAccount={activeAccount}
        onOpenReview={(entry) => {
          setDeathReviewMatch(entry);
          setTopMode("companion");
          setView("death-review");
        }}
      />
    </div>
  );
}

export default App;
