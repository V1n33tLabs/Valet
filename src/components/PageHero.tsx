import type { ReactNode } from "react";

interface PageHeroProps {
  badge?: string;
  badgeVariant?: "default" | "live" | "pro";
  title: string;
  subtitle: string;
  artUrl?: string;
  rightSlot?: ReactNode;
}

const DEFAULT_HERO_ART =
  "https://media.valorant-api.com/maps/7eaecc1b-4337-bbf6-6ab9-04b8f06b3319/splash.png";

function badgeEmoji(badge?: string, variant?: string): string {
  if (variant === "live") return "🔴";
  if (variant === "pro") return "👑";
  const b = (badge ?? "").toUpperCase();
  if (b.includes("SOCIAL")) return "👥";
  if (b.includes("SHOP") || b.includes("ROTATION")) return "🛍️";
  if (b.includes("BATTLEPASS")) return "🎟️";
  if (b.includes("RANKING") || b.includes("LEADERBOARD")) return "🏆";
  if (b.includes("DOSSIER") || b.includes("PLAYER")) return "🕵️";
  if (b.includes("COLLECTION") || b.includes("WEAPON")) return "🔫";
  if (b.includes("TRACK") || b.includes("HISTORY")) return "📜";
  if (b.includes("TIMELINE")) return "📰";
  if (b.includes("PROFILE")) return "🎴";
  if (b.includes("LIVE") || b.includes("MATCH")) return "⚔️";
  return "✨";
}

export function PageHero({
  badge,
  badgeVariant = "default",
  title,
  subtitle,
  artUrl = DEFAULT_HERO_ART,
  rightSlot,
}: PageHeroProps) {
  const badgeClasses =
    badgeVariant === "live"
      ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/30"
      : badgeVariant === "pro"
      ? "bg-amber-500/15 text-amber-300 border-amber-400/30"
      : "bg-white/[0.06] text-gray-300 border-white/10";

  return (
    <div className="group relative rounded-2xl overflow-hidden border border-white/[0.09] bg-[#0d0e14] min-h-[126px] flex flex-wrap items-center justify-between gap-4 px-7 py-6 shadow-[0_12px_40px_rgba(0,0,0,0.45)]">
      {/* Animated accent line */}
      <div className="absolute top-0 left-0 right-0 h-[2px] shimmer-line z-20" />
      {/* Faded right-side Valorant artwork */}
      <div className="absolute inset-0 pointer-events-none overflow-hidden">
        <img
          src={artUrl}
          alt=""
          className="absolute right-0 top-0 h-full w-2/3 object-cover opacity-35 transition-transform duration-700 ease-out group-hover:scale-[1.04]"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-[#0d0e14] via-[#0d0e14]/90 to-[#0d0e14]/25" />
        <div className="absolute -left-16 -top-16 w-56 h-56 rounded-full bg-[#ff4655]/10 blur-3xl" />
      </div>

      <div className="relative z-10 space-y-2 max-w-2xl">
        {badge && (
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wider border ${badgeClasses}`}
          >
            <span aria-hidden>{badgeEmoji(badge, badgeVariant)}</span>
            {badge}
            {badgeVariant === "live" && (
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 pulse-dot" />
            )}
          </span>
        )}
        <h1 className="text-3xl font-black tracking-tight text-gradient-riot">{title}</h1>
        <p className="text-sm text-gray-300/90">{subtitle}</p>
      </div>

      {rightSlot && <div className="relative z-10 flex items-center gap-2.5">{rightSlot}</div>}
    </div>
  );
}
