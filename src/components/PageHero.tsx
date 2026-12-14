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
      : "bg-white/[0.06] text-gray-400 border-white/10";

  return (
    <div className="relative rounded-2xl overflow-hidden border border-white/[0.08] bg-[#0d0e14] min-h-[126px] flex flex-wrap items-center justify-between gap-4 px-7 py-6">
      {/* Faded right-side Valorant artwork */}
      <div className="absolute inset-0 pointer-events-none overflow-hidden">
        <img
          src={artUrl}
          alt=""
          className="absolute right-0 top-0 h-full w-2/3 object-cover opacity-30"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-[#0d0e14] via-[#0d0e14]/90 to-[#0d0e14]/30" />
      </div>

      <div className="relative z-10 space-y-2 max-w-2xl">
        {badge && (
          <span
            className={`inline-flex items-center px-2.5 py-0.5 rounded-md text-[11px] font-bold uppercase tracking-wider border ${badgeClasses}`}
          >
            {badge}
          </span>
        )}
        <h1 className="text-3xl font-black text-white tracking-tight">{title}</h1>
        <p className="text-sm text-gray-300/85">{subtitle}</p>
      </div>

      {rightSlot && <div className="relative z-10 flex items-center gap-2.5">{rightSlot}</div>}
    </div>
  );
}
