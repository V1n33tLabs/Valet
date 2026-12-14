import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Users,
  Search,
  RefreshCw,
  Loader2,
  Send,
  MessageSquare,
  Copy,
  Check,
  Pin,
  Bell,
  UserPlus,
  ChevronDown,
  X,
} from "lucide-react";
import { PageHero } from "../components/PageHero";
import { resolveMapName } from "../utils/matchHelpers";

export interface RiotFriend {
  puuid: string;
  pid: string;
  gameName: string;
  gameTag: string;
  note: string;
  state: string;
  product: string;
  sessionState: string;
  queue: string;
  matchMap?: string;
  allyScore?: number;
  enemyScore?: number;
  accountLevel?: number;
  playerCardId?: string;
  partySize?: number;
  competitiveTier?: number | null;
}

interface RiotChatMessage {
  id: string;
  body: string;
  from: string;
  time: string;
  incoming: boolean;
}

function getStatusColor(state: string) {
  switch (state) {
    case "chat":
    case "online":
      return "bg-emerald-400";
    case "dnd":
      return "bg-[#ff4655]";
    case "away":
      return "bg-amber-400";
    case "mobile":
      return "bg-sky-400";
    default:
      return "bg-gray-600";
  }
}

function getStatusText(f: RiotFriend, mapName: string) {
  if (f.state === "offline") return "Offline";
  const q = f.queue ? f.queue.charAt(0).toUpperCase() + f.queue.slice(1) : "";
  if (f.sessionState === "INGAME") {
    const score =
      f.allyScore != null && f.enemyScore != null
        ? ` ${f.allyScore} - ${f.enemyScore}`
        : "";
    return `${mapName || "In Game"}${q ? ` • ${q}` : ""}${score}`;
  }
  if (f.sessionState === "PREGAME") return `Agent Select${q ? ` • ${q}` : ""}`;
  if (f.sessionState === "MENUS") {
    const party = f.partySize && f.partySize > 1 ? ` • Party of ${f.partySize}` : "";
    return `In Lobby${q ? ` • ${q}` : ""}${party}`;
  }
  if (f.state === "away") return "Away";
  if (f.state === "dnd") return "Do Not Disturb";
  return "Online";
}

export function FriendsView() {
  const [friends, setFriends] = useState<RiotFriend[]>([]);
  const [friendMaps, setFriendMaps] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [selectedFriend, setSelectedFriend] = useState<RiotFriend | null>(null);
  const [messages, setMessages] = useState<RiotChatMessage[]>([]);
  const [msgInput, setMsgInput] = useState("");
  const [sending, setSending] = useState(false);
  const [copiedPuuid, setCopiedPuuid] = useState<string | null>(null);
  const [pinnedPuuids, setPinnedPuuids] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem("valet_pinned_friends") || "[]");
    } catch {
      return [];
    }
  });
  const [watchedPuuids, setWatchedPuuids] = useState<string[]>([]);
  const [reminderBanner, setReminderBanner] = useState<string | null>(null);
  const [friendRequests, setFriendRequests] = useState<
    { puuid: string; pid: string; gameName: string; gameTag: string }[]
  >([]);
  const [requestsOpen, setRequestsOpen] = useState(false);
  const [reqToast, setReqToast] = useState<string | null>(null);
  const [recentChats, setRecentChats] = useState<Record<string, { lastMsg: string; date: string }>>(() => {
    try {
      return JSON.parse(localStorage.getItem("valet_recent_chats") || "{}");
    } catch {
      return {};
    }
  });

  const togglePin = (puuid: string) => {
    setPinnedPuuids((prev) => {
      const next = prev.includes(puuid) ? prev.filter((p) => p !== puuid) : [...prev, puuid];
      localStorage.setItem("valet_pinned_friends", JSON.stringify(next));
      return next;
    });
  };

  const toggleWatch = (puuid: string) => {
    setWatchedPuuids((prev) =>
      prev.includes(puuid) ? prev.filter((p) => p !== puuid) : [...prev, puuid]
    );
  };

  const handleFriendRequest = async (
    req: { puuid: string; gameName: string; gameTag: string },
    accept: boolean
  ) => {
    try {
      await invoke("respond_friend_request", {
        puuid: req.puuid,
        gameName: req.gameName,
        gameTag: req.gameTag,
        accept,
      });
      setFriendRequests((prev) => prev.filter((r) => r.puuid !== req.puuid));
      setReqToast(accept ? `Accepted ${req.gameName}` : "Friend request declined");
      setTimeout(() => setReqToast(null), 3000);
      if (accept) loadFriends(true);
    } catch {}
  };

  const declineAllRequests = async () => {
    for (const r of friendRequests) {
      await invoke("respond_friend_request", {
        puuid: r.puuid,
        gameName: r.gameName,
        gameTag: r.gameTag,
        accept: false,
      }).catch(() => {});
    }
    setFriendRequests([]);
    setReqToast("All friend requests declined");
    setTimeout(() => setReqToast(null), 3000);
  };

  const loadFriends = async (silent = false) => {
    if (!silent) setLoading(true);
    setError(null);
    try {
      const [list, reqs] = await Promise.all([
        invoke<RiotFriend[]>("fetch_riot_friends"),
        invoke<{ puuid: string; pid: string; gameName: string; gameTag: string }[]>("fetch_friend_requests").catch(() => []),
      ]);
      setFriends(list);
      setFriendRequests(reqs);
      setWatchedPuuids((prevWatched) => {
        const stillWatching: string[] = [];
        for (const p of prevWatched) {
          const f = list.find((item) => item.puuid === p);
          if (f && f.sessionState !== "INGAME") {
            setReminderBanner(`${f.gameName} finished their match and is back in the lobby!`);
          } else if (f) {
            stillWatching.push(p);
          }
        }
        return stillWatching;
      });
      const mapIds = Array.from(
        new Set(list.map((f) => f.matchMap).filter((m): m is string => Boolean(m)))
      );
      if (mapIds.length > 0) {
        const entries = await Promise.all(
          mapIds.map(async (id) => [id, await resolveMapName(id)] as const)
        );
        setFriendMaps(Object.fromEntries(entries));
      }
    } catch (err) {
      if (!silent) {
        setError(String(err));
        setFriends([]);
      }
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    loadFriends(false);
    const id = setInterval(() => loadFriends(true), 10000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (!selectedFriend?.pid) {
      setMessages([]);
      return;
    }
    let cancelled = false;
    invoke<RiotChatMessage[]>("fetch_friend_messages", { pid: selectedFriend.pid })
      .then((msgs) => {
        if (!cancelled) {
          setMessages(msgs);
          if (msgs.length > 0 && selectedFriend?.puuid) {
            const last = msgs[msgs.length - 1];
            const dt = new Date().toLocaleDateString("en-US", { month: "short", day: "numeric" });
            setRecentChats((prev) => {
              const next = { ...prev, [selectedFriend.puuid]: { lastMsg: last.body, date: dt } };
              localStorage.setItem("valet_recent_chats", JSON.stringify(next));
              return next;
            });
          }
        }
      })
      .catch(() => {
        if (!cancelled) setMessages([]);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedFriend?.pid]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFriend?.pid || !msgInput.trim() || sending) return;
    const text = msgInput.trim();
    setSending(true);
    try {
      await invoke("send_friend_message", { pid: selectedFriend.pid, message: text });
      setMessages((prev) => [
        ...prev,
        {
          id: String(Date.now()),
          body: text,
          from: "me",
          time: new Date().toISOString(),
          incoming: false,
        },
      ]);
      setMsgInput("");
    } catch (err) {
      setError(String(err));
    } finally {
      setSending(false);
    }
  };

  const onlineCount = friends.filter((f) => f.state !== "offline").length;
  const filtered = friends.filter((f) =>
    `${f.gameName}#${f.gameTag}`.toLowerCase().includes(search.trim().toLowerCase())
  );

  return (
    <div className="h-full flex flex-col p-6 gap-4 overflow-hidden">
      <PageHero
        badge="SOCIAL"
        title="Friends & chat."
        subtitle="Good company matters, during and after the match."
        rightSlot={
          <div className="flex items-center gap-2.5">
            <span className="px-2.5 py-1 rounded-lg bg-[#090a0f] border border-white/10 text-xs font-semibold text-gray-300">
              <span className="text-emerald-400 font-bold">{onlineCount}</span> online •{" "}
              {friends.length} total
            </span>
            <button
              onClick={() => loadFriends(false)}
              disabled={loading}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white/[0.06] hover:bg-white/[0.1] border border-white/10 text-xs font-bold text-white transition-all disabled:opacity-50"
            >
              {loading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              Refresh
            </button>
          </div>
        }
      />

      {reminderBanner && (
        <div className="px-4 py-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-xs font-bold text-emerald-300 flex items-center justify-between">
          <span>🔔 {reminderBanner}</span>
          <button onClick={() => setReminderBanner(null)} className="text-emerald-200 hover:text-white">
            Dismiss
          </button>
        </div>
      )}

      {/* 2-Column Friends List + Chat Thread (ValoCoach layout) */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left: Friends List */}
        <div className="lg:col-span-4 rounded-2xl bg-[#0d0e14] border border-white/[0.07] p-3.5 flex flex-col gap-3 min-h-0">
          <div className="flex items-center justify-between px-1">
            <span className="text-xs font-bold text-white flex items-center gap-2">
              <Users className="w-3.5 h-3.5 text-[#ff4655]" />
              Your friends ({filtered.length})
            </span>
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-gray-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter friends..."
              className="w-full bg-[#090a0f] border border-white/[0.07] rounded-lg pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-gray-500 focus:outline-none focus:border-[#ff4655]/40"
            />
          </div>

          {/* Friend Requests Collapsible Dropdown (matching ValoCoach) */}
          <div className="rounded-xl bg-[#090a0f] border border-white/[0.06] overflow-hidden">
            <button
              onClick={() => setRequestsOpen((o) => !o)}
              className="w-full px-3 py-2 flex items-center justify-between text-xs font-bold text-gray-200 hover:bg-white/[0.03]"
            >
              <span className="flex items-center gap-2">
                <UserPlus className="w-3.5 h-3.5 text-[#ff4655]" />
                Friend requests
              </span>
              <span className="flex items-center gap-1.5">
                {friendRequests.length > 0 && (
                  <span className="px-1.5 py-0.5 rounded bg-[#ff4655] text-white text-[10px] font-black">
                    {friendRequests.length}
                  </span>
                )}
                <ChevronDown
                  className={`w-3.5 h-3.5 text-gray-400 transition-transform ${
                    requestsOpen ? "rotate-180" : ""
                  }`}
                />
              </span>
            </button>
            {requestsOpen && (
              <div className="border-t border-white/[0.05] p-2 space-y-2 max-h-48 overflow-y-auto">
                <div className="flex items-center justify-between px-1">
                  <span className="text-[9px] font-bold uppercase tracking-wider text-gray-500">
                    INCOMING — {friendRequests.length}
                  </span>
                  {friendRequests.length > 0 && (
                    <button
                      onClick={declineAllRequests}
                      className="text-[9px] font-black uppercase text-[#ff4655] hover:underline"
                    >
                      ✕ DECLINE ALL
                    </button>
                  )}
                </div>
                {friendRequests.length === 0 ? (
                  <div className="text-[11px] text-gray-500 px-1 py-2">No pending requests.</div>
                ) : (
                  friendRequests.map((req) => (
                    <div
                      key={req.puuid}
                      className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg bg-[#0d0e14] border border-white/[0.05]"
                    >
                      <div className="min-w-0">
                        <div className="text-[11px] font-bold text-white truncate">
                          {req.gameName}
                        </div>
                        {req.gameTag && (
                          <div className="text-[9px] text-gray-500">#{req.gameTag}</div>
                        )}
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          onClick={() => handleFriendRequest(req, true)}
                          className="p-1 rounded bg-emerald-500/15 hover:bg-emerald-500/30 text-emerald-400"
                          title="Accept"
                        >
                          <Check className="w-3 h-3" />
                        </button>
                        <button
                          onClick={() => handleFriendRequest(req, false)}
                          className="p-1 rounded bg-white/[0.06] hover:bg-[#ff4655]/20 text-gray-400 hover:text-[#ff4655]"
                          title="Decline"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>

          <div className="flex-1 overflow-y-auto space-y-1 pr-0.5">
            {loading ? (
              <div className="py-10 flex justify-center">
                <Loader2 className="w-5 h-5 text-[#ff4655] animate-spin" />
              </div>
            ) : error ? (
              <div className="p-4 rounded-xl bg-[#090a0f] border border-white/[0.05] text-xs text-gray-400 text-center space-y-2">
                <p>{error}</p>
                <button
                  onClick={() => loadFriends(false)}
                  className="px-3 py-1 rounded bg-[#ff4655] text-white font-bold text-[11px]"
                >
                  Retry
                </button>
              </div>
            ) : filtered.length === 0 ? (
              <div className="py-8 text-center text-xs text-gray-500">
                No friends found.
              </div>
            ) : (
              (() => {
                const pinned = filtered.filter((f) => pinnedPuuids.includes(f.puuid));
                const online = filtered.filter(
                  (f) => f.state !== "offline" && !pinnedPuuids.includes(f.puuid)
                );
                const offline = filtered.filter(
                  (f) => f.state === "offline" && !pinnedPuuids.includes(f.puuid)
                );
                const renderRow = (f: RiotFriend) => {
                  const isSelected = selectedFriend?.puuid === f.puuid;
                  const isPinned = pinnedPuuids.includes(f.puuid);
                  const isWatched = watchedPuuids.includes(f.puuid);
                  const mapName = f.matchMap ? friendMaps[f.matchMap] || "" : "";
                  const cardImg = f.playerCardId
                    ? `https://media.valorant-api.com/playercards/${f.playerCardId}/smallart.png`
                    : null;
                  return (
                    <div
                      key={f.puuid}
                      onClick={() => setSelectedFriend(f)}
                      className={`w-full text-left flex items-center justify-between gap-2 p-2 rounded-xl border transition-all cursor-pointer group ${
                        isSelected
                          ? "bg-[#1a1116] border-[#ff4655]/35"
                          : "bg-transparent hover:bg-white/[0.03] border-transparent"
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="relative flex-shrink-0">
                          {cardImg ? (
                            <img
                              src={cardImg}
                              alt={f.gameName}
                              className="w-8 h-8 rounded-full object-cover border border-white/10"
                            />
                          ) : (
                            <div className="w-8 h-8 rounded-full bg-white/[0.05] border border-white/10 flex items-center justify-center text-[11px] font-bold text-gray-400">
                              {f.gameName.charAt(0).toUpperCase()}
                            </div>
                          )}
                          <span
                            className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-[#0d0e14] ${getStatusColor(
                              f.state
                            )}`}
                          />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-bold text-white truncate">
                              {f.gameName}
                            </span>
                            {f.gameTag && (
                              <span className="text-[10px] text-gray-500 font-normal">
                                #{f.gameTag}
                              </span>
                            )}
                            {f.competitiveTier != null && f.competitiveTier > 0 && (
                              <img
                                src={`https://media.valorant-api.com/competitivetiers/03621f52-342b-cf4e-4f86-9350a49c6d04/${f.competitiveTier}/smallicon.png`}
                                alt="Rank"
                                className="w-3.5 h-3.5 object-contain shrink-0"
                              />
                            )}
                          </div>
                          <div
                            className={`text-[10px] truncate ${
                              f.sessionState === "INGAME"
                                ? "text-[#ff7885] font-semibold"
                                : f.state !== "offline"
                                ? "text-emerald-400"
                                : "text-gray-500"
                            }`}
                          >
                            {getStatusText(f, mapName)}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 opacity-70 group-hover:opacity-100">
                        {f.sessionState === "INGAME" && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleWatch(f.puuid);
                            }}
                            title="Remind me when their match ends"
                            className={`p-1 rounded ${
                              isWatched ? "text-amber-400" : "text-gray-500 hover:text-white"
                            }`}
                          >
                            <Bell className="w-3 h-3" />
                          </button>
                        )}
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            togglePin(f.puuid);
                          }}
                          title={isPinned ? "Unpin friend" : "Pin friend"}
                          className={`p-1 rounded ${
                            isPinned ? "text-[#ff4655]" : "text-gray-500 hover:text-white"
                          }`}
                        >
                          <Pin className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  );
                };

                const recentList = filtered.filter((f) => Boolean(recentChats[f.puuid]) && !pinnedPuuids.includes(f.puuid));

                return (
                  <div className="space-y-3">
                    {recentList.length > 0 && (
                      <div className="space-y-1">
                        <div className="px-1.5 text-[10px] font-bold uppercase tracking-wider text-gray-500">
                          Recent conversations — {recentList.length}
                        </div>
                        {recentList.map(renderRow)}
                      </div>
                    )}
                    {pinned.length > 0 && (
                      <div className="space-y-1">
                        <div className="px-1.5 text-[10px] font-bold uppercase tracking-wider text-amber-400">
                          Pinned — {pinned.length}
                        </div>
                        {pinned.map(renderRow)}
                      </div>
                    )}
                    {online.length > 0 && (
                      <div className="space-y-1">
                        <div className="px-1.5 text-[10px] font-bold uppercase tracking-wider text-gray-500">
                          Online — {online.length}
                        </div>
                        {online.map(renderRow)}
                      </div>
                    )}
                    {offline.length > 0 && (
                      <div className="space-y-1">
                        <div className="px-1.5 text-[10px] font-bold uppercase tracking-wider text-gray-500">
                          Offline — {offline.length}
                        </div>
                        {offline.map(renderRow)}
                      </div>
                    )}
                  </div>
                );
              })()
            )}
          </div>
        </div>

        {/* Right: Chat Panel */}
        <div className="lg:col-span-8 rounded-2xl bg-[#0d0e14] border border-white/[0.07] flex flex-col min-h-0 overflow-hidden">
          {selectedFriend ? (
            <>
              <div className="px-5 py-3.5 border-b border-white/[0.06] flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <span
                    className={`w-2.5 h-2.5 rounded-full ${getStatusColor(
                      selectedFriend.state
                    )}`}
                  />
                  <div>
                    <div className="text-sm font-black text-white">
                      {selectedFriend.gameName}
                      {selectedFriend.gameTag && (
                        <span className="text-gray-500">#{selectedFriend.gameTag}</span>
                      )}
                    </div>
                    <div className="text-[11px] text-gray-400">
                      {getStatusText(
                        selectedFriend,
                        selectedFriend.matchMap
                          ? friendMaps[selectedFriend.matchMap] || ""
                          : ""
                      )}
                    </div>
                  </div>
                </div>

                <button
                  onClick={() => {
                    navigator.clipboard.writeText(
                      `${selectedFriend.gameName}#${selectedFriend.gameTag}`
                    );
                    setCopiedPuuid(selectedFriend.puuid);
                    setTimeout(() => setCopiedPuuid(null), 1500);
                  }}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] text-xs font-semibold text-gray-200"
                >
                  {copiedPuuid === selectedFriend.puuid ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  Copy Riot ID
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-5 space-y-2.5">
                {messages.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-center">
                    <MessageSquare className="w-8 h-8 text-gray-600 mb-2" />
                    <div className="text-sm font-bold text-white">No messages yet</div>
                    <p className="text-xs text-gray-400 mt-0.5 max-w-xs">
                      Messages sent here go through Riot Client to {selectedFriend.gameName}.
                    </p>
                  </div>
                ) : (
                  messages.map((m) => (
                    <div
                      key={m.id}
                      className={`flex ${m.incoming ? "justify-start" : "justify-end"}`}
                    >
                      <div
                        className={`max-w-[75%] px-3.5 py-2 rounded-xl text-xs ${
                          m.incoming
                            ? "bg-[#151620] text-gray-200 border border-white/[0.06]"
                            : "bg-[#ff4655] text-white"
                        }`}
                      >
                        {m.body}
                      </div>
                    </div>
                  ))
                )}
              </div>

              <form
                onSubmit={handleSend}
                className="p-3.5 border-t border-white/[0.06] flex items-center gap-2"
              >
                <input
                  type="text"
                  value={msgInput}
                  onChange={(e) => setMsgInput(e.target.value)}
                  placeholder={`Message ${selectedFriend.gameName}...`}
                  className="flex-1 bg-[#090a0f] border border-white/[0.08] rounded-xl px-3.5 py-2 text-xs text-white placeholder:text-gray-500 focus:outline-none focus:border-[#ff4655]/40"
                />
                <button
                  type="submit"
                  disabled={sending || !msgInput.trim()}
                  className="px-3.5 py-2 rounded-xl bg-[#ff4655] hover:bg-[#e63e4c] disabled:opacity-40 text-white text-xs font-bold flex items-center gap-1.5"
                >
                  <Send className="w-3.5 h-3.5" />
                  Send
                </button>
              </form>
            </>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center overflow-y-auto">
              <Users className="w-10 h-10 text-gray-600 mb-3" />
              <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-gray-500">
                A GOOD GAME STARTS WITH GOOD COMPANY
              </div>
              <h2 className="text-xl font-black text-white mt-1">
                Who&apos;s up for a game?
              </h2>
              <p className="text-xs text-gray-400 mt-1 max-w-sm">
                Select a friend on the left to view their status or send a direct Riot message.
              </p>

              {friends.filter((f) => f.state !== "offline").length > 0 && (
                <div className="w-full max-w-md mt-6 space-y-2 text-left">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-400">
                    • Online now ({friends.filter((f) => f.state !== "offline").length})
                  </div>
                  {friends
                    .filter((f) => f.state !== "offline")
                    .map((f) => {
                      const mapName = f.matchMap ? friendMaps[f.matchMap] || "" : "";
                      const cardImg = f.playerCardId
                        ? `https://media.valorant-api.com/playercards/${f.playerCardId}/smallart.png`
                        : null;
                      return (
                        <button
                          key={f.puuid}
                          onClick={() => setSelectedFriend(f)}
                          className="w-full flex items-center justify-between p-3 rounded-xl bg-[#090a0f] hover:bg-[#13141d] border border-white/[0.06] transition-all"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            {cardImg ? (
                              <img
                                src={cardImg}
                                alt={f.gameName}
                                className="w-9 h-9 rounded-full object-cover border border-white/10"
                              />
                            ) : (
                              <div className="w-9 h-9 rounded-full bg-white/5" />
                            )}
                            <div className="min-w-0">
                              <div className="text-xs font-bold text-white truncate">
                                {f.gameName}
                              </div>
                              <div className="text-[11px] text-[#ff7885] truncate">
                                {getStatusText(f, mapName)}
                              </div>
                            </div>
                          </div>
                          <MessageSquare className="w-4 h-4 text-gray-500 flex-shrink-0" />
                        </button>
                      );
                    })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {reqToast && (
        <div className="fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-xl bg-[#0d0e14] border border-white/15 shadow-2xl text-xs font-bold text-white flex items-center gap-2">
          <UserPlus className="w-3.5 h-3.5 text-[#ff4655]" />
          {reqToast}
        </div>
      )}
    </div>
  );
}
