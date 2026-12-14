import { getCurrentWindow } from "@tauri-apps/api/window";
import { Minus, Square, X, Compass, Map, Crosshair, Users } from "lucide-react";

export type TopMode = "companion" | "strategies" | "lineups";

interface TitleBarProps {
  topMode: TopMode;
  onTopModeChange: (mode: TopMode) => void;
  activePageTitle: string;
  onQuickSwitchAccount: () => void;
}

export function TitleBar({
  topMode,
  onTopModeChange,
  activePageTitle,
  onQuickSwitchAccount,
}: TitleBarProps) {
  const appWindow = getCurrentWindow();

  const modes: { id: TopMode; label: string; icon: typeof Compass }[] = [
    { id: "companion", label: "Companion", icon: Compass },
    { id: "strategies", label: "Strategies", icon: Map },
    { id: "lineups", label: "Lineups", icon: Crosshair },
  ];

  return (
    <div
      data-tauri-drag-region
      className="h-10 bg-[#09090d] border-b border-white/[0.06] flex items-center justify-between px-3 select-none z-50 flex-shrink-0"
    >
      {/* Left: Companion | Strategies | Lineups mode tabs */}
      <div className="flex items-center gap-1" data-tauri-drag-region="false">
        {modes.map((m) => {
          const Icon = m.icon;
          const active = topMode === m.id;
          return (
            <button
              key={m.id}
              onClick={() => onTopModeChange(m.id)}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold transition-all ${
                active
                  ? "bg-white/[0.08] text-white border border-white/[0.1]"
                  : "text-gray-500 hover:text-gray-200 hover:bg-white/[0.04] border border-transparent"
              }`}
            >
              <Icon className={`w-3.5 h-3.5 ${active ? "text-[#ff4655]" : "text-gray-500"}`} />
              <span>{m.label}</span>
            </button>
          );
        })}
      </div>

      {/* Center: • ACTIVE PAGE TITLE */}
      <div
        data-tauri-drag-region
        className="hidden sm:flex items-center gap-1.5 text-[11px] font-bold tracking-[0.16em] text-gray-300 uppercase pointer-events-none"
      >
        <span className="w-1.5 h-1.5 rounded-full bg-[#ff4655]" />
        <span>{activePageTitle}</span>
      </div>

      {/* Right: Account Switcher + Window Controls */}
      <div className="flex items-center gap-2" data-tauri-drag-region="false">
        <button
          onClick={onQuickSwitchAccount}
          className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-[11px] font-semibold text-gray-300 hover:text-white transition-all"
        >
          <Users className="w-3 h-3 text-[#ff4655]" />
          <span>Accounts</span>
        </button>

        <div className="flex items-center gap-0.5 ml-1">
          <button
            onClick={() => appWindow.minimize()}
            className="w-7 h-7 flex items-center justify-center rounded-md text-gray-400 hover:text-white hover:bg-white/10 transition-colors"
            title="Minimize"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => appWindow.toggleMaximize()}
            className="w-7 h-7 flex items-center justify-center rounded-md text-gray-400 hover:text-white hover:bg-white/10 transition-colors"
            title="Maximize"
          >
            <Square className="w-3 h-3" />
          </button>
          <button
            onClick={() => appWindow.close()}
            className="w-7 h-7 flex items-center justify-center rounded-md text-gray-400 hover:text-white hover:bg-[#ff4655] transition-colors"
            title="Close"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
