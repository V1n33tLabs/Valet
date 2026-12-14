import { useEffect, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  FileText,
  Crosshair,
  Link2,
  MessageSquare,
  Plus,
  Search,
  Palette,
  Trash2,
  Copy,
  Check,
  ExternalLink,
  Sparkles,
  Shield,
  Target,
  Bookmark,
  Bold,
  Italic,
  List,
} from "lucide-react";

type SectionTab = "notes" | "crosshairs" | "links" | "snippets";

interface MemoCrosshair {
  id: string;
  label: string;
  code: string;
}

interface MemoLink {
  id: string;
  label: string;
  url: string;
}

interface MemoSnippet {
  id: string;
  label: string;
  text: string;
}

interface MemoSection {
  id: string;
  name: string;
  color: string;
  icon: string;
  notes: string;
  crosshairs: MemoCrosshair[];
  links: MemoLink[];
  snippets: MemoSnippet[];
  updatedAt: number;
}

const SECTION_COLORS = [
  "#ff4655",
  "#f43f5e",
  "#fb7185",
  "#38bdf8",
  "#facc15",
  "#a78bfa",
  "#fb923c",
  "#e879f9",
  "#34d399",
  "#94a3b8",
];

const SECTION_ICONS = [
  { id: "file", label: "Notes", Icon: FileText },
  { id: "crosshair", label: "Crosshair", Icon: Crosshair },
  { id: "link", label: "Links", Icon: Link2 },
  { id: "chat", label: "Snippets", Icon: MessageSquare },
  { id: "sparkles", label: "Strats", Icon: Sparkles },
  { id: "shield", label: "Defense", Icon: Shield },
  { id: "target", label: "Aim", Icon: Target },
  { id: "bookmark", label: "Saved", Icon: Bookmark },
];

const STORAGE_KEY = "valet_memo_sections_v2";

function loadInitialSections(): MemoSection[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as MemoSection[];
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    // ignore and migrate
  }

  const legacyNotes = localStorage.getItem("valet_new_memo") || "";
  const legacyCrosshair = localStorage.getItem("valet_new_crosshair") || "";
  let legacyLinks: MemoLink[] = [];
  let legacySnippets: MemoSnippet[] = [];
  try {
    const rawLinks = JSON.parse(localStorage.getItem("valet_new_links") || "[]");
    if (Array.isArray(rawLinks)) {
      legacyLinks = rawLinks.map((l, idx) => ({
        id: `link-${idx}-${Date.now()}`,
        label: l.label || "Link",
        url: l.url || "",
      }));
    }
  } catch {
    // ignore
  }
  try {
    const rawSnips = JSON.parse(localStorage.getItem("valet_new_snippets") || "[]");
    if (Array.isArray(rawSnips)) {
      legacySnippets = rawSnips.map((s, idx) => ({
        id: `snip-${idx}-${Date.now()}`,
        label: s.label || "Snippet",
        text: s.text || "",
      }));
    }
  } catch {
    // ignore
  }

  return [
    {
      id: "general",
      name: "General",
      color: "#ff4655",
      icon: "file",
      notes: legacyNotes,
      crosshairs: legacyCrosshair
        ? [{ id: "ch-default", label: "Main Crosshair", code: legacyCrosshair }]
        : [],
      links: legacyLinks,
      snippets: legacySnippets,
      updatedAt: Date.now(),
    },
  ];
}

function getSectionIcon(iconId: string) {
  return SECTION_ICONS.find((i) => i.id === iconId)?.Icon ?? FileText;
}

export function MemoView() {
  const [sections, setSections] = useState<MemoSection[]>(loadInitialSections);
  const [activeId, setActiveId] = useState<string>(() => loadInitialSections()[0]?.id || "general");
  const [sectionSearch, setSectionSearch] = useState("");
  const [tab, setTab] = useState<SectionTab>("notes");
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [showWordCount, setShowWordCount] = useState(false);

  // Inputs for Crosshairs, Links, Chat Snippets
  const [chLabel, setChLabel] = useState("");
  const [chCode, setChCode] = useState("");
  const [linkLabel, setLinkLabel] = useState("");
  const [linkUrl, setLinkUrl] = useState("");
  const [snipLabel, setSnipLabel] = useState("");
  const [snipText, setSnipText] = useState("");

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(sections));
    } catch {
      // ignore storage quota errors
    }
  }, [sections]);

  useEffect(() => {
    setConfirmDelete(false);
    setRenaming(false);
  }, [activeId]);

  const activeSection = sections.find((s) => s.id === activeId) ?? sections[0];

  const updateActiveSection = (updater: (sec: MemoSection) => MemoSection) => {
    setSections((prev) =>
      prev.map((s) => (s.id === activeSection.id ? { ...updater(s), updatedAt: Date.now() } : s))
    );
  };

  const createSection = () => {
    const id = `sec-${Date.now()}`;
    const newSec: MemoSection = {
      id,
      name: "New Section",
      color: SECTION_COLORS[sections.length % SECTION_COLORS.length],
      icon: "file",
      notes: "",
      crosshairs: [],
      links: [],
      snippets: [],
      updatedAt: Date.now(),
    };
    setSections((prev) => [...prev, newSec]);
    setActiveId(id);
    setTab("notes");
  };

  const deleteActiveSection = () => {
    if (sections.length <= 1) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    const remaining = sections.filter((s) => s.id !== activeSection.id);
    setSections(remaining);
    setActiveId(remaining[0].id);
    setConfirmDelete(false);
  };

  const copyValue = (id: string, text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedId(id);
    setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1500);
  };

  const filteredSections = sections.filter((s) =>
    s.name.toLowerCase().includes(sectionSearch.trim().toLowerCase())
  );

  const totalWords = activeSection.notes.trim()
    ? activeSection.notes.trim().split(/\s+/).length
    : 0;

  const ActiveIcon = getSectionIcon(activeSection.icon);

  return (
    <div className="h-full flex flex-col p-6 gap-4 overflow-hidden">
      {/* Top Header */}
      <div className="flex items-center justify-between gap-4 shrink-0">
        <div>
          <h1 className="text-2xl font-black text-white tracking-tight">
            Memo<span className="text-[#ff4655]">.</span>
          </h1>
          <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-gray-500 mt-0.5">
            {sections.length} {sections.length === 1 ? "SECTION" : "SECTIONS"} &bull; SAVED ON THIS DEVICE
          </div>
        </div>

        <button
          onClick={() => setShowWordCount((v) => !v)}
          className="px-3 py-1.5 rounded-lg bg-[#0d0e14] border border-white/[0.08] hover:border-white/20 text-[10px] font-bold uppercase tracking-wider text-gray-300 transition-colors"
        >
          {showWordCount ? `${totalWords} WORDS IN SECTION` : "RECENT WORDS"}
        </button>
      </div>

      {/* Main 2-Column Workspace */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row gap-4">
        {/* Left Sidebar: Sections */}
        <div className="w-full lg:w-64 shrink-0 rounded-2xl bg-[#0d0e14] border border-white/[0.07] p-3.5 flex flex-col gap-3 min-h-0">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-gray-500">
              SECTIONS
            </span>
            <button
              onClick={createSection}
              className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#14161f] hover:bg-[#1d202d] border border-white/[0.08] text-[10px] font-bold text-white transition-colors"
            >
              <Plus className="w-3 h-3" />
              NEW
            </button>
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-gray-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={sectionSearch}
              onChange={(e) => setSectionSearch(e.target.value)}
              placeholder="Search sections..."
              className="w-full bg-[#090a0f] border border-white/[0.07] rounded-lg pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-gray-500 focus:outline-none focus:border-white/20"
            />
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto space-y-1.5 pr-0.5">
            {filteredSections.map((sec) => {
              const Icon = getSectionIcon(sec.icon);
              const isActive = sec.id === activeSection.id;
              const itemCount = sec.crosshairs.length + sec.links.length + sec.snippets.length;
              return (
                <button
                  key={sec.id}
                  onClick={() => setActiveId(sec.id)}
                  style={{
                    borderColor: isActive ? `${sec.color}66` : undefined,
                  }}
                  className={`w-full text-left p-2.5 rounded-xl border transition-all flex items-center gap-2.5 ${
                    isActive
                      ? "bg-[#14151e]"
                      : "bg-transparent border-transparent hover:bg-white/[0.03]"
                  }`}
                >
                  <div
                    className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0"
                    style={{
                      backgroundColor: `${sec.color}1f`,
                      color: sec.color,
                    }}
                  >
                    <Icon className="w-3.5 h-3.5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold text-white truncate">{sec.name}</div>
                    <div className="text-[10px] text-gray-500 truncate">
                      {sec.notes.trim() ? "Notes" : "Empty"} &bull; {itemCount} saved
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right Main Section Area */}
        <div className="flex-1 min-w-0 rounded-2xl bg-[#0d0e14] border border-white/[0.07] p-5 flex flex-col gap-4 min-h-0 relative">
          {/* Section Header */}
          <div className="flex flex-wrap items-start justify-between gap-3 shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <div
                className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border"
                style={{
                  backgroundColor: `${activeSection.color}1a`,
                  borderColor: `${activeSection.color}44`,
                  color: activeSection.color,
                }}
              >
                <ActiveIcon className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-[9px] font-bold uppercase tracking-[0.14em] text-gray-500">
                  CURRENT SECTION
                </div>
                {renaming ? (
                  <input
                    autoFocus
                    value={activeSection.name}
                    onChange={(e) =>
                      updateActiveSection((s) => ({ ...s, name: e.target.value }))
                    }
                    onBlur={() => {
                      if (!activeSection.name.trim()) {
                        updateActiveSection((s) => ({ ...s, name: "Untitled" }));
                      }
                      setRenaming(false);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") setRenaming(false);
                    }}
                    className="bg-[#090a0f] border border-white/20 rounded-lg px-2 py-0.5 text-base font-black text-white focus:outline-none mt-0.5"
                  />
                ) : (
                  <button
                    onClick={() => setRenaming(true)}
                    title="Click to rename section"
                    className="text-lg font-black text-white hover:text-gray-200 text-left truncate block"
                  >
                    {activeSection.name}
                  </button>
                )}
                <div className="text-[10px] text-gray-500">
                  Notes &bull; Crosshairs &bull; Links &bull; Chat Snippets
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 relative">
              <button
                onClick={() => setAppearanceOpen((v) => !v)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#090a0f] hover:bg-white/[0.06] border border-white/[0.08] text-xs font-semibold text-gray-200 transition-colors"
              >
                <Palette className="w-3.5 h-3.5" style={{ color: activeSection.color }} />
                Appearance
              </button>

              <button
                onClick={deleteActiveSection}
                disabled={sections.length <= 1}
                title={
                  sections.length <= 1
                    ? "Cannot delete the last section"
                    : confirmDelete
                    ? "Click again to confirm delete"
                    : "Delete section"
                }
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                  confirmDelete
                    ? "bg-[#ff4655] border-[#ff4655] text-white"
                    : "bg-[#090a0f] hover:bg-red-500/15 border-white/[0.08] text-gray-300 hover:text-red-400"
                }`}
              >
                <Trash2 className="w-3.5 h-3.5" />
                {confirmDelete ? "Confirm?" : "Delete"}
              </button>

              {appearanceOpen && (
                <div className="absolute right-0 top-10 z-30 w-72 rounded-2xl bg-[#11121a] border border-white/10 shadow-2xl p-4 space-y-4">
                  <div className="space-y-2">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-gray-400">
                      SECTION COLOR
                    </div>
                    <div className="grid grid-cols-5 gap-2">
                      {SECTION_COLORS.map((c) => (
                        <button
                          key={c}
                          onClick={() => updateActiveSection((s) => ({ ...s, color: c }))}
                          className={`w-7 h-7 rounded-full transition-transform ${
                            activeSection.color === c
                              ? "ring-2 ring-white ring-offset-2 ring-offset-[#11121a] scale-110"
                              : "hover:scale-105"
                          }`}
                          style={{ backgroundColor: c }}
                        />
                      ))}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-gray-400">
                      SECTION ICON
                    </div>
                    <div className="grid grid-cols-4 gap-2">
                      {SECTION_ICONS.map(({ id, label, Icon }) => (
                        <button
                          key={id}
                          title={label}
                          onClick={() => updateActiveSection((s) => ({ ...s, icon: id }))}
                          className={`p-2 rounded-lg border flex items-center justify-center transition-colors ${
                            activeSection.icon === id
                              ? "bg-white/[0.1] border-white/30 text-white"
                              : "bg-[#090a0f] border-white/[0.06] text-gray-400 hover:text-white"
                          }`}
                        >
                          <Icon className="w-4 h-4" />
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* 4-Tab Bar */}
          <div className="flex flex-wrap items-center gap-2 border-b border-white/[0.06] pb-3 shrink-0">
            {(
              [
                { id: "notes", label: "Notes", Icon: FileText, count: 0 },
                {
                  id: "crosshairs",
                  label: "Crosshairs",
                  Icon: Crosshair,
                  count: activeSection.crosshairs.length,
                },
                { id: "links", label: "Links", Icon: Link2, count: activeSection.links.length },
                {
                  id: "snippets",
                  label: "Chat Snippets",
                  Icon: MessageSquare,
                  count: activeSection.snippets.length,
                },
              ] as const
            ).map(({ id, label, Icon, count }) => {
              const active = tab === id;
              return (
                <button
                  key={id}
                  onClick={() => setTab(id)}
                  style={{
                    borderColor: active ? `${activeSection.color}66` : undefined,
                  }}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold border transition-all ${
                    active
                      ? "bg-white/[0.07] text-white"
                      : "bg-[#090a0f] border-white/[0.05] text-gray-400 hover:text-white"
                  }`}
                >
                  <Icon
                    className="w-3.5 h-3.5"
                    style={{ color: active ? activeSection.color : undefined }}
                  />
                  {label}
                  {count > 0 && (
                    <span className="px-1.5 py-0.2 rounded bg-white/[0.08] text-[10px] font-mono text-gray-300">
                      {count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Tab Body */}
          {tab === "notes" && (
            <div className="flex-1 min-h-0 flex flex-col gap-2">
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    updateActiveSection((s) => ({ ...s, notes: `${s.notes}**bold** ` }))
                  }
                  title="Insert bold markdown"
                  className="p-1.5 rounded-md bg-[#090a0f] border border-white/[0.06] text-gray-400 hover:text-white"
                >
                  <Bold className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    updateActiveSection((s) => ({ ...s, notes: `${s.notes}_italic_ ` }))
                  }
                  title="Insert italic markdown"
                  className="p-1.5 rounded-md bg-[#090a0f] border border-white/[0.06] text-gray-400 hover:text-white"
                >
                  <Italic className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    updateActiveSection((s) => ({
                      ...s,
                      notes: `${s.notes}${s.notes && !s.notes.endsWith("\n") ? "\n" : ""}- `,
                    }))
                  }
                  title="Insert bullet"
                  className="p-1.5 rounded-md bg-[#090a0f] border border-white/[0.06] text-gray-400 hover:text-white"
                >
                  <List className="w-3 h-3" />
                </button>
              </div>

              <textarea
                value={activeSection.notes}
                maxLength={10000}
                onChange={(e) =>
                  updateActiveSection((s) => ({ ...s, notes: e.target.value }))
                }
                placeholder="Write strats, lineups, setups, or match notes here..."
                style={{ borderColor: `${activeSection.color}55` }}
                className="flex-1 min-h-0 w-full bg-[#090a0f] border rounded-xl p-4 text-xs text-gray-200 focus:outline-none font-mono leading-relaxed resize-none"
              />

              <div className="flex items-center justify-between text-[10px] text-gray-500 shrink-0">
                <span className="flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                  Autosaved locally
                </span>
                <span className="font-mono">
                  {activeSection.notes.length} / 10000 characters
                </span>
              </div>
            </div>
          )}

          {tab === "crosshairs" && (
            <div className="flex-1 min-h-0 flex flex-col justify-between gap-4">
              <div className="flex-1 min-h-0 overflow-y-auto space-y-2">
                {activeSection.crosshairs.length === 0 ? (
                  <div className="h-full min-h-[180px] rounded-xl bg-[#090a0f] border border-white/[0.05] flex flex-col items-center justify-center gap-2 text-xs text-gray-500">
                    <Crosshair className="w-5 h-5 text-gray-600" />
                    <span>No crosshairs saved in this section yet.</span>
                  </div>
                ) : (
                  activeSection.crosshairs.map((ch) => (
                    <div
                      key={ch.id}
                      className="p-3.5 rounded-xl bg-[#090a0f] border border-white/[0.06] flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-white">{ch.label}</div>
                        <div className="text-[11px] font-mono text-gray-400 truncate mt-0.5">
                          {ch.code}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          onClick={() => copyValue(ch.id, ch.code)}
                          className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs font-bold text-white"
                        >
                          {copiedId === ch.id ? (
                            <Check className="w-3.5 h-3.5 text-emerald-400" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          {copiedId === ch.id ? "Copied" : "Copy"}
                        </button>
                        <button
                          onClick={() =>
                            updateActiveSection((s) => ({
                              ...s,
                              crosshairs: s.crosshairs.filter((x) => x.id !== ch.id),
                            }))
                          }
                          className="p-1.5 rounded-lg bg-white/[0.04] hover:bg-red-500/20 text-gray-400 hover:text-red-400"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>

              <div className="p-4 rounded-xl bg-[#090a0f] border border-white/[0.06] space-y-2.5 shrink-0">
                <div className="text-[10px] font-bold uppercase tracking-wider text-gray-400">
                  SAVE CROSSHAIR PROFILE
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    value={chLabel}
                    onChange={(e) => setChLabel(e.target.value)}
                    placeholder="Label (e.g. TenZ Cyan)"
                    className="sm:w-48 bg-[#0d0e14] border border-white/10 rounded-lg px-3 py-2 text-xs text-white focus:outline-none"
                  />
                  <input
                    value={chCode}
                    onChange={(e) => setChCode(e.target.value)}
                    placeholder="0;P;c;5;h;0;0l;4;0o;2;0a;1;0f;0;1b;0"
                    className="flex-1 bg-[#0d0e14] border border-white/10 rounded-lg px-3 py-2 text-xs font-mono text-white focus:outline-none"
                  />
                  <button
                    onClick={() => {
                      if (!chCode.trim()) return;
                      updateActiveSection((s) => ({
                        ...s,
                        crosshairs: [
                          ...s.crosshairs,
                          {
                            id: `ch-${Date.now()}`,
                            label: chLabel.trim() || "Crosshair",
                            code: chCode.trim(),
                          },
                        ],
                      }));
                      setChLabel("");
                      setChCode("");
                    }}
                    className="px-4 py-2 rounded-lg bg-white/[0.08] hover:bg-white/[0.15] border border-white/10 text-xs font-black uppercase text-white shrink-0"
                  >
                    SAVE CROSSHAIR
                  </button>
                </div>
              </div>
            </div>
          )}

          {tab === "links" && (
            <div className="flex-1 min-h-0 flex flex-col justify-between gap-4">
              <div className="flex-1 min-h-0 overflow-y-auto space-y-2">
                {activeSection.links.length === 0 ? (
                  <div className="h-full min-h-[180px] rounded-xl bg-[#090a0f] border border-white/[0.05] flex flex-col items-center justify-center gap-2 text-xs text-gray-500">
                    <Link2 className="w-5 h-5 text-gray-600" />
                    <span>No reference links saved in this section yet.</span>
                  </div>
                ) : (
                  activeSection.links.map((l) => (
                    <div
                      key={l.id}
                      className="p-3.5 rounded-xl bg-[#090a0f] border border-white/[0.06] flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-white truncate">{l.label}</div>
                        <div className="text-[11px] text-gray-500 truncate mt-0.5">{l.url}</div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          onClick={() => openUrl(l.url)}
                          className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs font-bold text-white"
                        >
                          Open <ExternalLink className="w-3 h-3" />
                        </button>
                        <button
                          onClick={() =>
                            updateActiveSection((s) => ({
                              ...s,
                              links: s.links.filter((x) => x.id !== l.id),
                            }))
                          }
                          className="p-1.5 rounded-lg bg-white/[0.04] hover:bg-red-500/20 text-gray-400 hover:text-red-400"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>

              <div className="p-4 rounded-xl bg-[#090a0f] border border-white/[0.06] space-y-2.5 shrink-0">
                <div className="text-[10px] font-bold uppercase tracking-wider text-gray-400">
                  SAVE REFERENCE LINK
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    value={linkLabel}
                    onChange={(e) => setLinkLabel(e.target.value)}
                    placeholder="Label (e.g. Split Sage Wall Video)"
                    className="sm:w-56 bg-[#0d0e14] border border-white/10 rounded-lg px-3 py-2 text-xs text-white focus:outline-none"
                  />
                  <input
                    value={linkUrl}
                    onChange={(e) => setLinkUrl(e.target.value)}
                    placeholder="https://..."
                    className="flex-1 bg-[#0d0e14] border border-white/10 rounded-lg px-3 py-2 text-xs text-white focus:outline-none"
                  />
                  <button
                    onClick={() => {
                      if (!linkUrl.trim()) return;
                      updateActiveSection((s) => ({
                        ...s,
                        links: [
                          ...s.links,
                          {
                            id: `lnk-${Date.now()}`,
                            label: linkLabel.trim() || linkUrl.trim(),
                            url: linkUrl.trim(),
                          },
                        ],
                      }));
                      setLinkLabel("");
                      setLinkUrl("");
                    }}
                    className="px-4 py-2 rounded-lg bg-white/[0.08] hover:bg-white/[0.15] border border-white/10 text-xs font-black uppercase text-white shrink-0"
                  >
                    SAVE LINK
                  </button>
                </div>
              </div>
            </div>
          )}

          {tab === "snippets" && (
            <div className="flex-1 min-h-0 flex flex-col justify-between gap-4">
              <div className="flex-1 min-h-0 overflow-y-auto space-y-2">
                {activeSection.snippets.length === 0 ? (
                  <div className="h-full min-h-[180px] rounded-xl bg-[#090a0f] border border-white/[0.05] flex flex-col items-center justify-center gap-2 text-xs text-gray-500">
                    <MessageSquare className="w-5 h-5 text-gray-600" />
                    <span>No text snippets saved in this section yet.</span>
                  </div>
                ) : (
                  activeSection.snippets.map((sn) => (
                    <div
                      key={sn.id}
                      className="p-3.5 rounded-xl bg-[#090a0f] border border-white/[0.06] flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-white">{sn.label}</div>
                        <div className="text-[11px] font-mono text-gray-400 truncate mt-0.5">
                          {sn.text}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          onClick={() => copyValue(sn.id, sn.text)}
                          className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs font-bold text-white"
                        >
                          {copiedId === sn.id ? (
                            <Check className="w-3.5 h-3.5 text-emerald-400" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          {copiedId === sn.id ? "Copied" : "Copy"}
                        </button>
                        <button
                          onClick={() =>
                            updateActiveSection((s) => ({
                              ...s,
                              snippets: s.snippets.filter((x) => x.id !== sn.id),
                            }))
                          }
                          className="p-1.5 rounded-lg bg-white/[0.04] hover:bg-red-500/20 text-gray-400 hover:text-red-400"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>

              <div className="p-4 rounded-xl bg-[#090a0f] border border-white/[0.06] space-y-2.5 shrink-0">
                <div className="text-[10px] font-bold uppercase tracking-wider text-gray-400">
                  SAVE QUICK SNIPPET
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    value={snipLabel}
                    onChange={(e) => setSnipLabel(e.target.value)}
                    placeholder="Label (e.g. Eco strat)"
                    className="sm:w-48 bg-[#0d0e14] border border-white/10 rounded-lg px-3 py-2 text-xs text-white focus:outline-none"
                  />
                  <input
                    value={snipText}
                    onChange={(e) => setSnipText(e.target.value)}
                    placeholder="Message Text..."
                    className="flex-1 bg-[#0d0e14] border border-white/10 rounded-lg px-3 py-2 text-xs text-white focus:outline-none"
                  />
                  <button
                    onClick={() => {
                      if (!snipText.trim()) return;
                      updateActiveSection((s) => ({
                        ...s,
                        snippets: [
                          ...s.snippets,
                          {
                            id: `snp-${Date.now()}`,
                            label: snipLabel.trim() || "Snippet",
                            text: snipText.trim(),
                          },
                        ],
                      }));
                      setSnipLabel("");
                      setSnipText("");
                    }}
                    className="px-4 py-2 rounded-lg bg-white/[0.08] hover:bg-white/[0.15] border border-white/10 text-xs font-black uppercase text-white shrink-0"
                  >
                    SAVE SNIPPET
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
