import { useState, useEffect } from "react";
import {
  Palette,
  Monitor,
  Database,
  Heart,
  RefreshCw,
  CheckCircle2,
  FolderOpen,
  ExternalLink,
  ArrowLeft,
  ArrowRight,
  Eye,
  EyeOff,
  Keyboard,
  Info,
  Layers,
  Globe,
  ShieldCheck,
  FileText,
  MessageCircle,
  Users,
  Scale,
  ChevronRight,
  ChevronUp,
  ChevronDown,
} from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { openUrl } from "@tauri-apps/plugin-opener";
import type { UpdateInfo } from "../hooks/useUpdateChecker";
import { THEMES, applyThemeById } from "../utils/appearance";
import { clearMatchHelpersCache } from "../utils/matchHelpers";
import { clearStoreCatalogCache } from "../utils/storeHelpers";
import { clearLoadoutCatalogCache } from "./LoadoutView";

interface SettingsViewProps {
  riotClientPath: string;
  onSaveRiotClientPath: (path: string) => void;
  updateInfo: UpdateInfo & { checkForUpdates: (manual?: boolean) => void };
}

type SettingsTab = "appearance" | "window" | "data" | "about";

function SettingsToggle({
  checked,
  disabled = false,
  onChange,
}: {
  checked: boolean;
  disabled?: boolean;
  onChange: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        onChange();
      }}
      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors duration-200 ${
        disabled ? "opacity-60 cursor-not-allowed" : "cursor-pointer"
      } ${checked ? "bg-[#ff4655] border-[#ff4655]" : "bg-white/[0.08] border-white/10"}`}
    >
      <span
        className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform duration-200 ${
          checked ? "translate-x-4" : "translate-x-0.5"
        }`}
      />
    </button>
  );
}

export function SettingsView({
  riotClientPath,
  onSaveRiotClientPath,
  updateInfo,
}: SettingsViewProps) {
  const [tab, setTab] = useState<SettingsTab>("appearance");
  const [showAllThemes, setShowAllThemes] = useState(false);
  const [theme, setTheme] = useState(() => localStorage.getItem("valet_theme") || "valet");
  const [perfMode, setPerfMode] = useState(() => localStorage.getItem("valet_perf") === "1");
  const [reduceAnim, setReduceAnim] = useState(() => localStorage.getItem("valet_reduce_anim") === "1");
  const [disableBlur, setDisableBlur] = useState(() => localStorage.getItem("valet_no_blur") === "1");
  const [closeToTray, setCloseToTray] = useState(true);
  const [matchReminders, setMatchReminders] = useState(true);
  const [overlayOpen, setOverlayOpen] = useState(false);
  const [overlayEnabled, setOverlayEnabled] = useState(
    () => localStorage.getItem("valet_overlay_enabled") !== "0"
  );
  const [overlayShortcut, setOverlayShortcut] = useState(
    () => localStorage.getItem("valet_overlay_shortcut") || "Alt+Shift+D"
  );
  const [shortcutInput, setShortcutInput] = useState(
    () => localStorage.getItem("valet_overlay_shortcut") || "Alt+Shift+D"
  );
  const [shortcutSaved, setShortcutSaved] = useState(false);
  const [shortcutError, setShortcutError] = useState<string | null>(null);
  const [overlayAlwaysOnTop, setOverlayAlwaysOnTop] = useState(
    () => localStorage.getItem("valet_overlay_ontop") !== "0"
  );
  const [overlayAutoOpen, setOverlayAutoOpen] = useState(
    () => localStorage.getItem("valet_overlay_auto") === "1"
  );
  const [overlayOpacity, setOverlayOpacity] = useState<number>(() => {
    const v = Number(localStorage.getItem("valet_overlay_opacity") || "92");
    return Number.isFinite(v) ? Math.min(100, Math.max(50, v)) : 92;
  });

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    listen<boolean>("overlay-visibility-changed", (ev) => {
      setOverlayOpen(Boolean(ev.payload));
    })
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => {});
    return () => {
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    invoke("set_overlay_hotkey", {
      shortcut: overlayShortcut,
      enabled: overlayEnabled,
    }).catch(() => {});
  }, []);
  const [pathInput, setPathInput] = useState(riotClientPath);
  const [detected, setDetected] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [clearedMsg, setClearedMsg] = useState<string | null>(null);
  const [showLineups, setShowLineups] = useState(
    () => localStorage.getItem("valet_show_lineups") !== "0"
  );
  const [showTerms, setShowTerms] = useState(false);
  const [creditsOpen, setCreditsOpen] = useState(true);
  const [riotDisclaimerOpen, setRiotDisclaimerOpen] = useState(true);
  const [checkedUpdatesOnce, setCheckedUpdatesOnce] = useState(false);

  const toggleShowLineups = () => {
    const next = !showLineups;
    setShowLineups(next);
    localStorage.setItem("valet_show_lineups", next ? "1" : "0");
    window.dispatchEvent(new Event("valet-lineups-setting-changed"));
  };

  useEffect(() => {
    document.documentElement.setAttribute("data-perf", perfMode ? "1" : "0");
    document.documentElement.setAttribute("data-reduce-anim", perfMode || reduceAnim ? "1" : "0");
    document.documentElement.setAttribute("data-no-blur", perfMode || disableBlur ? "1" : "0");
    localStorage.setItem("valet_perf", perfMode ? "1" : "0");
    localStorage.setItem("valet_reduce_anim", reduceAnim ? "1" : "0");
    localStorage.setItem("valet_no_blur", disableBlur ? "1" : "0");
  }, [perfMode, reduceAnim, disableBlur]);

  useEffect(() => {
    applyThemeById(theme);
  }, [theme]);

  useEffect(() => {
    invoke<string>("detect_riot_client_path")
      .then((p) => {
        setDetected(p);
        if (!riotClientPath) setPathInput(p);
      })
      .catch(() => {});
  }, [riotClientPath]);

  const handleSavePath = () => {
    onSaveRiotClientPath(pathInput.trim());
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  const activeTheme = THEMES.find((t) => t.id === theme) ?? THEMES[0];

  return (
    <div className="h-full overflow-y-auto p-6 space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#ff4655]">
            MAKE VALET YOURS
          </div>
          <h1 className="text-2xl font-black tracking-tight text-gradient-riot">⚙️ Settings</h1>
          <p className="text-xs text-gray-400">
            A few small adjustments. A better fit for you.
          </p>
        </div>
        <div className="text-[11px] text-gray-500 flex items-center gap-2">
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
          <span>Preferences save automatically</span>
          <span className="text-gray-600">|</span>
          <span className="font-mono">v3.4</span>
        </div>
      </div>

      {/* 4-Tab Bar */}
      <div className="flex items-center gap-6 border-b border-white/[0.06]">
        {(
          [
            { id: "appearance", label: "Appearance", icon: Palette },
            { id: "window", label: "Overlay & window", icon: Monitor },
            { id: "data", label: "Data & storage", icon: Database },
            { id: "about", label: "About", icon: Heart },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`flex items-center gap-2 pb-2.5 text-xs font-semibold border-b-2 transition-all ${
                active
                  ? "border-[#ff4655] text-white"
                  : "border-transparent text-gray-400 hover:text-white"
              }`}
            >
              <Icon className={`w-3.5 h-3.5 ${active ? "text-[#ff4655]" : ""}`} />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* Tab Content */}
      {tab === "appearance" && showAllThemes && (
        <div className="rounded-2xl bg-[#0d0e14] border border-white/[0.07] p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-white/[0.06]">
            <div className="flex items-center gap-3">
              <button
                onClick={() => setShowAllThemes(false)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#090a0f] border border-white/10 hover:border-white/25 text-xs font-bold text-gray-200 transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back
              </button>
              <div>
                <div className="text-sm font-black text-white">Themes</div>
                <div className="text-[11px] text-gray-400">
                  Choose the color palette used across VALET. Changes apply instantly.
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#090a0f] border border-white/10">
              <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: activeTheme.primary }} />
              <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: activeTheme.secondary }} />
              <span className="text-[10px] font-black uppercase tracking-wider text-white">
                {activeTheme.name}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {THEMES.map((t) => {
              const isActive = theme === t.id;
              return (
                <button
                  key={t.id}
                  onClick={() => setTheme(t.id)}
                  style={{ backgroundColor: t.bg }}
                  className={`text-left rounded-xl p-3 border transition-all space-y-2.5 ${
                    isActive
                      ? "border-white/60 ring-1 ring-white/30 shadow-lg"
                      : "border-white/[0.06] hover:border-white/20"
                  }`}
                >
                  <div className="flex gap-2 h-16">
                    <div className="w-4 rounded bg-white/[0.04] p-1 flex flex-col gap-1">
                      <span className="w-2 h-1 rounded-full" style={{ backgroundColor: t.primary }} />
                      <span className="w-2 h-0.5 rounded-full bg-white/15" />
                      <span className="w-2 h-0.5 rounded-full bg-white/15" />
                    </div>
                    <div className="flex-1 flex flex-col gap-1.5">
                      <div className={`h-5 rounded bg-gradient-to-r ${t.gradient}`} />
                      <div className="flex-1 flex gap-1.5">
                        <div className="flex-1 rounded bg-white/[0.03] border border-white/[0.04]" />
                        <div className="w-7 flex flex-col justify-between">
                          <div className="h-2 rounded bg-white/[0.06]" />
                          <div className="h-2 rounded" style={{ backgroundColor: t.primary }} />
                        </div>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-black text-white">{t.name}</div>
                      <div className="text-[10px] text-gray-500">{t.desc}</div>
                    </div>
                    {isActive ? (
                      <span
                        className="px-2 py-0.5 rounded-full text-[9px] font-black uppercase text-black"
                        style={{ backgroundColor: t.primary }}
                      >
                        ✓ ACTIVE
                      </span>
                    ) : (
                      <div className="flex items-center gap-1">
                        <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: t.primary }} />
                        <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: t.secondary }} />
                      </div>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {tab === "appearance" && !showAllThemes && (
        <div className="rounded-2xl bg-[#0d0e14] border border-white/[0.07] p-5 space-y-5">
          <div>
            <h2 className="text-sm font-black text-white">Appearance</h2>
            <p className="text-xs text-gray-400">
              Your colors, your comfort. Make the interface feel right.
            </p>
          </div>

          {/* Compact Active Theme Showcase + Mini Preview */}
          <div className="rounded-xl bg-[#090a0f] border border-white/[0.06] p-4 grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
            <div className="lg:col-span-7 space-y-3">
              <div className="flex items-center gap-2">
                <span className="text-lg font-black text-white">{activeTheme.name}</span>
                <span
                  className="px-2 py-0.5 rounded-full text-[9px] font-black uppercase text-black"
                  style={{ backgroundColor: activeTheme.primary }}
                >
                  Active
                </span>
              </div>
              <p className="text-xs text-gray-400">{activeTheme.desc}. Changes apply across every surface immediately.</p>
              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                {THEMES.map((t) => {
                  const selected = theme === t.id;
                  return (
                    <button
                      key={t.id}
                      onClick={() => setTheme(t.id)}
                      title={t.name}
                      className={`w-6 h-6 rounded-full transition-all duration-150 ${
                        selected
                          ? "ring-2 ring-white ring-offset-2 ring-offset-[#090a0f] scale-110"
                          : "ring-1 ring-white/15 hover:ring-white/40 hover:scale-105"
                      }`}
                      style={{
                        background: `linear-gradient(135deg, ${t.primary} 0%, ${t.secondary} 100%)`,
                      }}
                    />
                  );
                })}
              </div>
              <div>
                <button
                  onClick={() => setShowAllThemes(true)}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-gray-300 hover:text-white transition-colors"
                >
                  Explore all themes <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Live Mini Preview */}
            <div
              style={{ backgroundColor: activeTheme.bg }}
              className="lg:col-span-5 rounded-xl p-3 border border-white/10 flex gap-2.5 h-28"
            >
              <div className="w-8 rounded-lg bg-white/[0.04] p-1.5 flex flex-col gap-1.5">
                <span className="w-4 h-1.5 rounded-full" style={{ backgroundColor: activeTheme.primary }} />
                <span className="w-4 h-1 rounded-full bg-white/15" />
                <span className="w-3 h-1 rounded-full bg-white/15" />
                <span className="w-4 h-1 rounded-full bg-white/15" />
              </div>
              <div className="flex-1 flex flex-col gap-2">
                <div className={`h-7 rounded-lg bg-gradient-to-r ${activeTheme.gradient} px-2 flex items-center`}>
                  <span className="text-[9px] font-black text-white uppercase tracking-wider">VALET</span>
                </div>
                <div className="flex-1 flex gap-2">
                  <div className="flex-1 rounded-lg bg-white/[0.03] border border-white/[0.05]" />
                  <div className="w-12 flex flex-col justify-between">
                    <div className="h-3 rounded bg-white/[0.06]" />
                    <div className="h-3 rounded" style={{ backgroundColor: activeTheme.primary }} />
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-gray-500">
              Rendering
            </div>
            {[
              {
                label: "Performance mode",
                desc: "Reduce visual effects and background blur for a lighter interface.",
                val: perfMode,
                disabled: false,
                toggle: () => setPerfMode((v) => !v),
              },
              {
                label: "Reduce animations",
                desc: "Keep transitions quick and movement to a minimum.",
                val: perfMode || reduceAnim,
                disabled: perfMode,
                toggle: () => setReduceAnim((v) => !v),
              },
              {
                label: "Disable blur",
                desc: "Use solid backgrounds instead of frosted surfaces.",
                val: perfMode || disableBlur,
                disabled: perfMode,
                toggle: () => setDisableBlur((v) => !v),
              },
            ].map((item) => (
              <div
                key={item.label}
                onClick={() => !item.disabled && item.toggle()}
                className={`flex items-center justify-between p-3.5 rounded-xl bg-[#090a0f] border border-white/[0.05] transition-colors ${
                  item.disabled ? "opacity-75" : "cursor-pointer hover:border-white/[0.12]"
                }`}
              >
                <div>
                  <div className="text-xs font-bold text-white">{item.label}</div>
                  <div className="text-[11px] text-gray-500">{item.desc}</div>
                </div>
                <SettingsToggle checked={item.val} disabled={item.disabled} onChange={item.toggle} />
              </div>
            ))}
            {perfMode && (
              <div className="text-[11px] text-amber-400/90 px-1">
                Turn off Performance mode to adjust animations and blur individually. Your previous preferences will return.
              </div>
            )}
          </div>
        </div>
      )}

      {tab === "window" && (
        <div className="rounded-2xl bg-[#0d0e14] border border-white/[0.07] p-5 space-y-4">
          <div>
            <h2 className="text-sm font-black text-white">Overlay &amp; window</h2>
            <p className="text-xs text-gray-400">
              Configure Riot Client launcher path and desktop behavior.
            </p>
          </div>

          {/* Riot Client Path */}
          <div className="p-4 rounded-xl bg-[#090a0f] border border-white/[0.06] space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="text-xs font-bold text-white flex items-center gap-2">
                <FolderOpen className="w-3.5 h-3.5 text-[#ff4655]" />
                Riot Client Executable Path
              </div>
              {detected && (
                <button
                  onClick={() => setPathInput(detected)}
                  className="text-[10px] font-semibold text-[#ff4655] hover:underline"
                >
                  Use auto-detected
                </button>
              )}
            </div>
            <div className="flex gap-2">
              <input
                value={pathInput}
                onChange={(e) => setPathInput(e.target.value)}
                placeholder="C:\Riot Games\Riot Client\RiotClientServices.exe"
                className="flex-1 bg-[#0d0e14] border border-white/10 rounded-lg px-3 py-2 text-xs font-mono text-white"
              />
              <button
                onClick={handleSavePath}
                className="px-4 py-2 rounded-lg bg-[#ff4655] hover:bg-[#e63e4c] text-white text-xs font-bold"
              >
                {saved ? "Saved!" : "Save"}
              </button>
            </div>
          </div>

          {/* Ready When You Are Banner */}
          <div className="p-4 rounded-xl bg-[#090a0f] border border-white/[0.06] flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3.5">
              <div className="w-10 h-10 rounded-xl bg-[#ff4655]/10 border border-[#ff4655]/30 flex items-center justify-center shrink-0">
                <Layers className="w-5 h-5 text-[#ff4655]" />
              </div>
              <div>
                <div className="flex items-center gap-1.5 text-xs font-black text-white">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                  Ready when you are
                </div>
                <div className="text-[11px] text-gray-400">
                  Match context, one shortcut away.
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              {overlayShortcut.split("+").map((k, idx) => (
                <kbd
                  key={idx}
                  className="px-2.5 py-1 rounded-lg bg-[#0d0e14] border border-white/15 text-[11px] font-mono font-bold text-gray-200 shadow-sm"
                >
                  {k.trim()}
                </kbd>
              ))}
            </div>
          </div>

          {/* In-game overlay section */}
          <div className="p-4 rounded-xl bg-[#090a0f] border border-white/[0.06] space-y-3.5">
            <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-wider text-gray-500">
              <Eye className="w-3.5 h-3.5" />
              In-game overlay
            </div>

            {/* Enable overlay */}
            <div
              onClick={() => {
                const next = !overlayEnabled;
                setOverlayEnabled(next);
                localStorage.setItem("valet_overlay_enabled", next ? "1" : "0");
                invoke("set_overlay_hotkey", { shortcut: overlayShortcut, enabled: next }).catch(() => {});
              }}
              className="flex items-center justify-between p-3 rounded-xl bg-[#0d0e14] border border-white/[0.05] cursor-pointer hover:border-white/[0.12] transition-colors"
            >
              <div>
                <div className="text-xs font-bold text-white">Enable overlay</div>
                <div className="text-[11px] text-gray-500">
                  Make the overlay and its keyboard shortcut available.
                </div>
              </div>
              <SettingsToggle
                checked={overlayEnabled}
                onChange={() => {
                  const next = !overlayEnabled;
                  setOverlayEnabled(next);
                  localStorage.setItem("valet_overlay_enabled", next ? "1" : "0");
                  invoke("set_overlay_hotkey", { shortcut: overlayShortcut, enabled: next }).catch(() => {});
                }}
              />
            </div>

            {/* Overlay visibility */}
            <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl bg-[#0d0e14] border border-white/[0.05]">
              <div>
                <div className="text-xs font-bold text-white">Overlay visibility</div>
                <div className="text-[11px] text-gray-500">
                  Open it now to check its position, or hide it until your next game.
                </div>
              </div>
              <button
                disabled={!overlayEnabled}
                onClick={async () => {
                  try {
                    const next = await invoke<boolean>("toggle_live_overlay", {
                      alwaysOnTop: overlayAlwaysOnTop,
                    });
                    setOverlayOpen(next);
                  } catch {}
                }}
                className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-bold border transition-colors disabled:opacity-40 ${
                  overlayOpen
                    ? "bg-[#1a1116] border-[#ff4655]/50 text-white"
                    : "bg-[#090a0f] border-white/15 hover:border-white/30 text-white"
                }`}
              >
                {overlayOpen ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                {overlayOpen ? "Hide overlay" : "Show overlay"}
              </button>
            </div>

            {/* Keyboard shortcut */}
            <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl bg-[#0d0e14] border border-white/[0.05]">
              <div>
                <div className="text-xs font-bold text-white">Keyboard shortcut</div>
                <div className="text-[11px] text-gray-500">
                  Use a combination like Alt+D or Ctrl+Shift+O.
                </div>
                {shortcutError && (
                  <div className="text-[10px] text-red-400 mt-0.5">{shortcutError}</div>
                )}
              </div>
              <div className="flex items-center gap-2">
                <Keyboard className="w-4 h-4 text-gray-500" />
                <input
                  value={shortcutInput}
                  onChange={(e) => setShortcutInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Control" || e.key === "Alt" || e.key === "Shift" || e.key === "Meta") return;
                    if (e.altKey || e.ctrlKey || e.shiftKey) {
                      e.preventDefault();
                      const parts: string[] = [];
                      if (e.ctrlKey) parts.push("Ctrl");
                      if (e.altKey) parts.push("Alt");
                      if (e.shiftKey) parts.push("Shift");
                      const k = e.key.length === 1 ? e.key.toUpperCase() : e.key;
                      parts.push(k);
                      setShortcutInput(parts.join("+"));
                    }
                  }}
                  placeholder="Alt+D"
                  className="w-32 bg-[#090a0f] border border-white/10 rounded-lg px-3 py-1.5 text-xs font-mono font-bold text-white focus:outline-none focus:border-[#ff4655]/50"
                />
                <button
                  onClick={async () => {
                    setShortcutError(null);
                    const clean = shortcutInput.trim() || "Alt+D";
                    try {
                      await invoke("set_overlay_hotkey", {
                        shortcut: clean,
                        enabled: overlayEnabled,
                      });
                      setOverlayShortcut(clean);
                      setShortcutInput(clean);
                      localStorage.setItem("valet_overlay_shortcut", clean);
                      setShortcutSaved(true);
                      setTimeout(() => setShortcutSaved(false), 1800);
                    } catch (err) {
                      setShortcutError(String(err));
                    }
                  }}
                  className="px-3.5 py-1.5 rounded-lg bg-[#090a0f] border border-white/10 hover:border-white/25 text-xs font-bold text-white transition-colors"
                >
                  {shortcutSaved ? "Saved!" : "Save"}
                </button>
              </div>
            </div>

            {/* VALORANT Windowed Fullscreen Warning */}
            <div className="p-3 rounded-xl bg-[#0d0e14] border border-amber-400/20 flex items-center gap-2.5 text-xs text-gray-300">
              <Info className="w-4 h-4 text-amber-400 shrink-0" />
              <span>
                In VALORANT, select <strong className="text-white">Windowed Fullscreen</strong> so the overlay can appear over your game.
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div
                onClick={() => {
                  const next = !overlayAlwaysOnTop;
                  setOverlayAlwaysOnTop(next);
                  localStorage.setItem("valet_overlay_ontop", next ? "1" : "0");
                  invoke("set_overlay_always_on_top", { onTop: next }).catch(() => {});
                }}
                className="flex items-center justify-between p-3 rounded-xl bg-[#0d0e14] border border-white/[0.05] cursor-pointer hover:border-white/[0.12] transition-colors"
              >
                <div>
                  <div className="text-xs font-bold text-white">Always on top</div>
                  <div className="text-[10px] text-gray-500">Keep overlay above VALORANT (borderless).</div>
                </div>
                <SettingsToggle
                  checked={overlayAlwaysOnTop}
                  onChange={() => {
                    const next = !overlayAlwaysOnTop;
                    setOverlayAlwaysOnTop(next);
                    localStorage.setItem("valet_overlay_ontop", next ? "1" : "0");
                    invoke("set_overlay_always_on_top", { onTop: next }).catch(() => {});
                  }}
                />
              </div>

              <div
                onClick={() => {
                  const next = !overlayAutoOpen;
                  setOverlayAutoOpen(next);
                  localStorage.setItem("valet_overlay_auto", next ? "1" : "0");
                }}
                className="flex items-center justify-between p-3 rounded-xl bg-[#0d0e14] border border-white/[0.05] cursor-pointer hover:border-white/[0.12] transition-colors"
              >
                <div>
                  <div className="text-xs font-bold text-white">Auto-open in match</div>
                  <div className="text-[10px] text-gray-500">Launch overlay automatically on match start.</div>
                </div>
                <SettingsToggle
                  checked={overlayAutoOpen}
                  onChange={() => {
                    const next = !overlayAutoOpen;
                    setOverlayAutoOpen(next);
                    localStorage.setItem("valet_overlay_auto", next ? "1" : "0");
                  }}
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-4 px-3 py-2.5 rounded-xl bg-[#0d0e14] border border-white/[0.05]">
              <div>
                <div className="text-xs font-bold text-white">Overlay opacity</div>
                <div className="text-[10px] text-gray-500">Adjust transparency of the floating window.</div>
              </div>
              <div className="flex items-center gap-3 w-44">
                <input
                  type="range"
                  min={50}
                  max={100}
                  value={overlayOpacity}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    setOverlayOpacity(v);
                    localStorage.setItem("valet_overlay_opacity", String(v));
                  }}
                  className="flex-1 accent-[#ff4655] cursor-pointer"
                />
                <span className="text-xs font-mono font-bold text-white w-9 text-right">
                  {overlayOpacity}%
                </span>
              </div>
            </div>
          </div>

          {[
            {
              label: "Close to tray",
              desc: "Keep Valet running in the background when you close its window.",
              val: closeToTray,
              set: setCloseToTray,
            },
            {
              label: "Windows match reminders",
              desc: "Notify when a friend finishes their match or returns to lobby.",
              val: matchReminders,
              set: setMatchReminders,
            },
          ].map((item) => (
            <div
              key={item.label}
              onClick={() => item.set(!item.val)}
              className="flex items-center justify-between p-3.5 rounded-xl bg-[#090a0f] border border-white/[0.05] hover:border-white/[0.12] cursor-pointer transition-colors"
            >
              <div>
                <div className="text-xs font-bold text-white">{item.label}</div>
                <div className="text-[11px] text-gray-500">{item.desc}</div>
              </div>
              <SettingsToggle checked={item.val} onChange={() => item.set(!item.val)} />
            </div>
          ))}
        </div>
      )}

      {tab === "data" && (
        <div className="space-y-6">
          <div className="rounded-2xl bg-[#0d0e14] border border-white/[0.07] p-6 space-y-5">
            {/* Header */}
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="text-base font-black text-white">Data &amp; storage</h2>
                <p className="text-xs text-gray-400 mt-0.5">
                  Give stale information a fresh start.
                </p>
              </div>
              <Database className="w-4 h-4 text-gray-500 mt-1 shrink-0" />
            </div>

            {/* Inner Hero Banner */}
            <div className="rounded-xl bg-[#07080c] border border-white/[0.06] p-4 flex items-center gap-3.5">
              <div className="w-10 h-10 rounded-xl bg-[#ff4655]/10 border border-[#ff4655]/25 flex items-center justify-center shrink-0">
                <Database className="w-5 h-5 text-[#ff4655]" />
              </div>
              <div>
                <div className="text-xs font-bold text-white">
                  A fresh start for cached data.
                </div>
                <div className="text-[11px] text-gray-400 mt-0.5">
                  Use these when ranks, profiles, or artwork don&apos;t look up to date.
                </div>
              </div>
            </div>

            {clearedMsg && (
              <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-xs text-emerald-300 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{clearedMsg}</span>
              </div>
            )}

            {/* Cached content */}
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-[11px] font-semibold text-gray-400">
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Cached content</span>
              </div>

              {/* Ranks, profiles & store */}
              <div className="flex flex-wrap items-center justify-between gap-4 py-2">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-white">
                    Ranks, profiles &amp; store
                  </div>
                  <div className="text-[11px] text-gray-500 mt-0.5">
                    Clear cached game information. Fresh data is fetched when you next open the relevant screen.
                  </div>
                </div>
                <button
                  onClick={() => {
                    sessionStorage.clear();
                    window.dispatchEvent(new Event("valet-refresh-game-data"));
                    setClearedMsg(
                      "Cached ranks, profiles, and store data cleared. Fresh data will load on next view."
                    );
                    setTimeout(() => setClearedMsg(null), 3000);
                  }}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#14161f] hover:bg-[#1c1f2b] border border-white/[0.08] text-xs font-bold text-white transition-colors shrink-0"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Refresh game data
                </button>
              </div>

              {/* Game artwork catalog */}
              <div className="flex flex-wrap items-center justify-between gap-4 py-2">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-white">
                    Game artwork catalog
                  </div>
                  <div className="text-[11px] text-gray-500 mt-0.5">
                    Refresh the saved catalog for skins, cards, agents, and other game artwork.
                  </div>
                </div>
                <button
                  onClick={() => {
                    clearMatchHelpersCache();
                    clearStoreCatalogCache();
                    clearLoadoutCatalogCache();
                    setClearedMsg(
                      "Game artwork catalog cleared. Fresh skins, cards, and agent artwork will be fetched automatically."
                    );
                    setTimeout(() => setClearedMsg(null), 3000);
                  }}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#14161f] hover:bg-[#1c1f2b] border border-white/[0.08] text-xs font-bold text-white transition-colors shrink-0"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Refresh catalog
                </button>
              </div>

              {/* Reassurance note */}
              <div className="flex items-center gap-2 text-[11px] text-gray-500 pt-1">
                <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                <span>
                  Refreshing cached data keeps your preferences, saved loadouts, notes, and strategies.
                </span>
              </div>
            </div>

            <div className="border-t border-white/[0.06]" />

            {/* Lineups */}
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-[11px] font-semibold text-gray-400">
                <Globe className="w-3.5 h-3.5" />
                <span>Lineups</span>
              </div>

              <div
                onClick={toggleShowLineups}
                className="flex items-center justify-between gap-6 py-1.5 cursor-pointer"
              >
                <div className="min-w-0 max-w-3xl">
                  <div className="text-xs font-bold text-white">
                    Show lineups from LineupsValorant
                  </div>
                  <div className="text-[11px] text-gray-500 leading-relaxed mt-0.5">
                    Lineups and setups on Live Match and in the Lineups workspace are loaded from the Lineups service at lineupsvalorant.com, which can see your IP address and stores no account data from the app. Their pictures load from its image host, which sees your IP address too, and may stay in the app&apos;s browser cache for up to 30 days.
                  </div>
                </div>
                <SettingsToggle checked={showLineups} onChange={toggleShowLineups} />
              </div>
            </div>
          </div>

          <div className="flex items-center justify-center gap-2 text-[11px] text-gray-500 pb-2">
            <img src="/valet-icon.png" alt="Valet" className="w-4 h-4 rounded" />
            <span>A companion that fits the way you play.</span>
          </div>
        </div>
      )}

      {tab === "about" && showTerms && (
        <div className="space-y-6">
          <div className="rounded-2xl bg-[#0d0e14] border border-white/[0.07] p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-white/[0.06]">
              <div className="flex items-center gap-3">
                <button
                  onClick={() => setShowTerms(false)}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#090a0f] border border-white/10 hover:border-white/25 text-xs font-bold text-gray-200 transition-colors"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Back
                </button>
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#ff4655]">
                    LEGAL
                  </div>
                  <h2 className="text-base font-black text-white">Terms of Use</h2>
                  <div className="text-[11px] text-gray-500">Last updated: December 2026</div>
                </div>
              </div>
              <FileText className="w-4 h-4 text-gray-500 shrink-0" />
            </div>

            <div className="space-y-4 text-xs text-gray-400 leading-relaxed">
              <p>
                These Terms of Use govern your use of VALET (&quot;VALET&quot;, &quot;the app&quot;, &quot;we&quot;), a free desktop companion application for VALORANT on Windows. By using VALET, you agree to these terms.
              </p>

              <div className="space-y-1.5">
                <h3 className="text-xs font-bold text-white">1. What VALET is</h3>
                <p>
                  VALET is a free companion and fast account switcher for VALORANT. It lets you save and switch between multiple Riot accounts for faster login and game launching, and reads session and match information that your Riot client already receives to show live matches, match history, progression, store offers, friends, and loadouts, plus local notes and strategies. VALET does not inject code into the game, read game memory, or automate gameplay.
                </p>
              </div>

              <div className="space-y-1.5">
                <h3 className="text-xs font-bold text-white">2. Eligibility and requirements</h3>
                <p>
                  VALET runs on 64-bit Windows 10 or Windows 11 with a valid VALORANT installation. You are responsible for complying with Riot Games&apos; Terms of Service and all applicable game rules.
                </p>
              </div>

              <div className="space-y-1.5">
                <h3 className="text-xs font-bold text-white">3. Relationship to Riot Games</h3>
                <p>
                  VALET is an independent, third-party application and is not affiliated with, endorsed, sponsored, or approved by Riot Games, Inc. VALORANT and all related properties are trademarks of Riot Games, Inc.
                </p>
              </div>

              <div className="space-y-1.5">
                <h3 className="text-xs font-bold text-white">4. Privacy &amp; local data</h3>
                <p>
                  Your saved account sessions (for fast switching), preferences, saved loadouts, notes, and strategies are stored locally on your device. VALET communicates directly with your local Riot Client and public VALORANT catalog endpoints from your PC.
                </p>
              </div>

              <div className="space-y-1.5">
                <h3 className="text-xs font-bold text-white">5. Lineups &amp; third-party services</h3>
                <p>
                  When enabled in Data &amp; storage, community lineups and setups are fetched from lineupsvalorant.com. Discord Rich Presence is optional and only active when enabled in the Discord tab while Discord desktop is running.
                </p>
              </div>

              <div className="space-y-1.5">
                <h3 className="text-xs font-bold text-white">6. Updates</h3>
                <p>
                  VALET may check GitHub releases for new versions. Installing updates is optional and initiated by you.
                </p>
              </div>

              <div className="space-y-1.5">
                <h3 className="text-xs font-bold text-white">7. No warranty &amp; limitation of liability</h3>
                <p>
                  VALET is provided &quot;as is&quot; without warranty of any kind. To the fullest extent permitted by law, the author is not liable for any indirect, incidental, or consequential damages arising from use of the app.
                </p>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-center gap-2 text-[11px] text-gray-500 pb-2">
            <img src="/valet-icon.png" alt="Valet" className="w-4 h-4 rounded" />
            <span>A companion that fits the way you play.</span>
          </div>
        </div>
      )}

      {tab === "about" && !showTerms && (
        <div className="space-y-6">
          <div className="rounded-2xl bg-[#0d0e14] border border-white/[0.07] p-6 space-y-5">
            {/* Header */}
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="text-base font-black text-white">About</h2>
                <p className="text-xs text-gray-400 mt-0.5">
                  The people, releases, and details behind VALET.
                </p>
              </div>
              <Heart className="w-4 h-4 text-gray-500 mt-1 shrink-0" />
            </div>

            {/* Hero Card with Big Logo PNG */}
            <div className="rounded-xl bg-[#07080c] border border-white/[0.06] p-5 flex items-center gap-5">
              <div className="w-20 h-20 rounded-2xl bg-[#ff4655]/10 border border-[#ff4655]/25 p-2 flex items-center justify-center shrink-0 shadow-[0_0_24px_rgba(255,70,85,0.18)]">
                <img
                  src="/valet-icon.png"
                  alt="Valet"
                  className="w-full h-full object-contain rounded-xl"
                />
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#ff4655]">
                  FOR VALORANT PLAYERS
                </div>
                <div className="text-2xl font-black text-white tracking-tight mt-0.5">
                  VALET <span className="text-xs font-mono font-semibold text-gray-400 ml-1">v3.4</span>
                </div>
                <div className="text-xs text-gray-400 mt-0.5">
                  Built for the little things around your game.
                </div>
              </div>
            </div>

            {/* Keep up to date */}
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-[11px] font-semibold text-gray-400">
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Keep up to date</span>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4 py-1">
                <div>
                  <div className="text-xs font-bold text-white">App updates</div>
                  <div className="text-[11px] text-gray-500 mt-0.5">
                    {updateInfo.updateAvailable
                      ? `Update v${updateInfo.latestVersion} is available!`
                      : "Check whether a newer version of VALET is available."}
                  </div>
                </div>
                <button
                  onClick={() => {
                    setCheckedUpdatesOnce(true);
                    updateInfo.checkForUpdates(true);
                  }}
                  disabled={updateInfo.checking}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#14161f] hover:bg-[#1c1f2b] border border-white/[0.08] text-xs font-bold text-white transition-colors disabled:opacity-60"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${updateInfo.checking ? "animate-spin" : ""}`} />
                  {updateInfo.checking ? "Checking..." : "Check for updates"}
                </button>
              </div>

              {checkedUpdatesOnce && !updateInfo.checking && (
                <div
                  className={`p-3 rounded-lg border text-xs flex items-center justify-between gap-3 ${
                    updateInfo.updateAvailable
                      ? "bg-[#ff4655]/10 border-[#ff4655]/25 text-rose-200"
                      : "bg-[#090a0f] border-white/[0.06] text-gray-300"
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <CheckCircle2
                      className={`w-4 h-4 shrink-0 ${
                        updateInfo.updateAvailable ? "text-[#ff4655]" : "text-emerald-400"
                      }`}
                    />
                    <span>
                      {updateInfo.updateAvailable
                        ? `Update v${updateInfo.latestVersion} available.`
                        : "You're up to date (v3.4)."}
                    </span>
                  </div>
                  {updateInfo.updateAvailable && (updateInfo.releaseUrl || updateInfo.downloadUrl) && (
                    <button
                      onClick={() => openUrl((updateInfo.releaseUrl || updateInfo.downloadUrl)!)}
                      className="px-2.5 py-1 rounded bg-[#ff4655] hover:bg-[#ff5c6a] text-[11px] font-bold text-white"
                    >
                      Download
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="border-t border-white/[0.06]" />

            {/* Terms & Conditions */}
            <button
              onClick={() => setShowTerms(true)}
              className="w-full flex items-center justify-between gap-4 py-1.5 text-left group"
            >
              <div className="flex items-center gap-3">
                <FileText className="w-4 h-4 text-gray-400 shrink-0" />
                <div>
                  <div className="text-xs font-bold text-white group-hover:text-[#ff4655] transition-colors">
                    Terms &amp; Conditions
                  </div>
                  <div className="text-[11px] text-gray-500 mt-0.5">
                    The terms of using VALET.
                  </div>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-gray-500 group-hover:text-white transition-colors" />
            </button>

            <div className="border-t border-white/[0.06]" />

            {/* Contact support (Discord profile link) */}
            <button
              onClick={() => openUrl("https://discord.com/users/757225983236505650")}
              className="w-full flex items-center justify-between gap-4 py-1.5 text-left group"
            >
              <div className="flex items-center gap-3">
                <MessageCircle className="w-4 h-4 text-gray-400 shrink-0" />
                <div>
                  <div className="text-xs font-bold text-white group-hover:text-[#ff4655] transition-colors">
                    Contact support
                  </div>
                  <div className="text-[11px] text-gray-500 mt-0.5">
                    https://discord.com/users/757225983236505650
                  </div>
                </div>
              </div>
              <ExternalLink className="w-4 h-4 text-gray-500 group-hover:text-white transition-colors" />
            </button>

            {/* Credits & acknowledgements */}
            <div className="rounded-xl bg-[#090a0f] border border-white/[0.06] overflow-hidden">
              <button
                onClick={() => setCreditsOpen((v) => !v)}
                className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-white/[0.02] transition-colors"
              >
                <div className="flex items-center gap-2.5 text-xs font-bold text-white">
                  <Users className="w-4 h-4 text-gray-400" />
                  <span>Credits &amp; acknowledgements</span>
                </div>
                {creditsOpen ? (
                  <ChevronUp className="w-4 h-4 text-gray-500" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-gray-500" />
                )}
              </button>

              {creditsOpen && (
                <div className="px-4 pb-4 pt-2 border-t border-white/[0.05] space-y-3">
                  <div className="flex items-center gap-3">
                    <img
                      src="/valet-icon.png"
                      alt="Valet"
                      className="w-8 h-8 rounded-lg object-contain bg-[#ff4655]/10 p-1"
                    />
                    <div>
                      <div className="text-xs font-bold text-white">
                        Built with Love by Vineet
                      </div>
                      <div className="text-[11px] text-gray-500">
                        VALET is built and maintained by Vineet for the VALORANT community.
                      </div>
                    </div>
                  </div>
                  <div className="text-[11px] text-gray-500">
                    Game artwork by{" "}
                    <button
                      onClick={() => openUrl("https://valorant-api.com")}
                      className="text-gray-300 hover:text-white underline underline-offset-2"
                    >
                      valorant-api.com
                    </button>{" "}
                    &bull; Lineups by{" "}
                    <button
                      onClick={() => openUrl("https://lineupsvalorant.com")}
                      className="text-gray-300 hover:text-white underline underline-offset-2"
                    >
                      lineupsvalorant.com
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Legal / takedown line */}
            <div className="flex items-center gap-2 text-[11px] text-gray-500 pt-1">
              <Scale className="w-3.5 h-3.5 shrink-0" />
              <span>
                For Riot Games, rights holders, and legal or takedown requests:{" "}
                <button
                  onClick={() => openUrl("https://discord.com/users/757225983236505650")}
                  className="text-white font-semibold hover:text-[#ff4655] transition-colors"
                >
                  discord.com/users/757225983236505650
                </button>
              </span>
            </div>

            {/* Riot Games disclaimer */}
            <div className="rounded-xl bg-[#090a0f] border border-white/[0.06] overflow-hidden">
              <button
                onClick={() => setRiotDisclaimerOpen((v) => !v)}
                className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-white/[0.02] transition-colors"
              >
                <div className="flex items-center gap-2.5 text-xs font-bold text-white">
                  <Scale className="w-4 h-4 text-gray-400" />
                  <span>Riot Games disclaimer</span>
                </div>
                {riotDisclaimerOpen ? (
                  <ChevronUp className="w-4 h-4 text-gray-500" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-gray-500" />
                )}
              </button>

              {riotDisclaimerOpen && (
                <div className="px-4 pb-4 pt-2 border-t border-white/[0.05] text-[11px] text-gray-400 leading-relaxed">
                  VALET isn&apos;t endorsed by Riot Games and doesn&apos;t reflect the views of Riot Games or anyone involved in producing or managing Riot Games properties. Riot Games and associated properties are trademarks of Riot Games, Inc.
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center justify-center gap-2 text-[11px] text-gray-500 pb-2">
            <img src="/valet-icon.png" alt="Valet" className="w-4 h-4 rounded" />
            <span>A companion that fits the way you play.</span>
          </div>
        </div>
      )}
    </div>
  );
}
