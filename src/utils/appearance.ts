export interface AppTheme {
  id: string;
  name: string;
  desc: string;
  primary: string;
  secondary: string;
  gradient: string;
  bg: string;
}

export const THEMES: AppTheme[] = [
  { id: "valet", name: "VALET", desc: "Obsidian and red", primary: "#ff4655", secondary: "#f4f4f5", gradient: "from-[#ff4655]/60 to-[#f4f4f5]/50", bg: "#090a0f" },
  { id: "black", name: "Black", desc: "Monochrome OLED", primary: "#ff4655", secondary: "#ffffff", gradient: "from-[#ff4655]/70 to-white/60", bg: "#050507" },
  { id: "radiant", name: "Radiant", desc: "Red and white", primary: "#ef4444", secondary: "#fecaca", gradient: "from-red-500/75 to-rose-200/70", bg: "#0b0b10" },
  { id: "icebox", name: "Icebox", desc: "Arctic frost", primary: "#06b6d4", secondary: "#38bdf8", gradient: "from-cyan-400/75 to-sky-300/70", bg: "#070e14" },
  { id: "lotus", name: "Lotus", desc: "Sakura garden", primary: "#ec4899", secondary: "#facc15", gradient: "from-pink-400/70 to-amber-400/70", bg: "#10080e" },
  { id: "reaver", name: "Reaver", desc: "Violet shadow", primary: "#8b5cf6", secondary: "#c4b5fd", gradient: "from-violet-500/75 to-indigo-300/65", bg: "#0a0812" },
  { id: "prime", name: "Prime", desc: "Gold standard", primary: "#f59e0b", secondary: "#fde047", gradient: "from-amber-500/75 to-yellow-300/70", bg: "#0d0b06" },
  { id: "glitchpop", name: "Glitchpop", desc: "Cyber district", primary: "#d946ef", secondary: "#22d3ee", gradient: "from-fuchsia-500/75 to-cyan-400/75", bg: "#0d0812" },
  { id: "sovereign", name: "Sovereign", desc: "Ivory and gold", primary: "#eab308", secondary: "#fef08a", gradient: "from-yellow-400/75 to-amber-100/70", bg: "#0a0c08" },
  { id: "elderflame", name: "Elderflame", desc: "Ember and flame", primary: "#f97316", secondary: "#fdba74", gradient: "from-orange-500/75 to-amber-300/65", bg: "#120906" },
];

export function applyThemeById(themeId: string) {
  const t = THEMES.find((x) => x.id === themeId) ?? THEMES[0];
  document.documentElement.setAttribute("data-theme", t.id);
  document.documentElement.style.setProperty("--accent-primary", t.primary);
  document.documentElement.style.setProperty("--accent-secondary", t.secondary);
  localStorage.setItem("valet_theme", t.id);
}

export function applySavedAppearance() {
  const themeId = localStorage.getItem("valet_theme") || "valet";
  const perf = localStorage.getItem("valet_perf") === "1";
  const reduceAnim = localStorage.getItem("valet_reduce_anim") === "1";
  const noBlur = localStorage.getItem("valet_no_blur") === "1";

  applyThemeById(themeId);
  document.documentElement.setAttribute("data-perf", perf ? "1" : "0");
  document.documentElement.setAttribute("data-reduce-anim", perf || reduceAnim ? "1" : "0");
  document.documentElement.setAttribute("data-no-blur", perf || noBlur ? "1" : "0");
}
