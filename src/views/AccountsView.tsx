import { AnimatePresence, motion } from "framer-motion";
import { Search, Users, Sparkles, UserPlus } from "lucide-react";
import { useState } from "react";
import type { Account } from "../types/account";
import { AccountCard } from "../components/AccountCard";
import { AccountProfileModal } from "../components/AccountProfileModal";

interface AccountsViewProps {
  accounts: Account[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onRemove: (id: string) => void;
  onRefresh: (id: string) => void;
  onLaunch: (id: string) => void;
  launchingId: string | null;
  onAddAccount: () => void;
  onMove: (id: string, direction: "prev" | "next") => void;
  onReorder: (fromId: string, toId: string) => void;
  onRelogin: () => void;
  onUpdate: (id: string, updates: Partial<Account>) => void;
}

export function AccountsView({
  accounts,
  activeId,
  onSelect,
  onRemove,
  onRefresh,
  onLaunch,
  launchingId,
  onAddAccount,
  onMove,
  onReorder,
  onRelogin,
  onUpdate,
}: AccountsViewProps) {
  const [search, setSearch] = useState("");
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const [profileAccount, setProfileAccount] = useState<Account | null>(null);

  const filtered = accounts.filter(
    (a) =>
      a.displayName.toLowerCase().includes(search.toLowerCase()) ||
      (a.riotId?.toLowerCase().includes(search.toLowerCase()) ?? false)
  );

  return (
    <div className="flex flex-col h-full bg-mesh">
      {/* Header */}
      <div className="flex items-center justify-between px-7 pt-6 pb-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="font-black text-2xl tracking-tight text-white">
              Accounts
            </h1>
            <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-[#ff4655]/15 text-[#ff4655] border border-[#ff4655]/20">
              {accounts.length}
            </span>
          </div>
          <p className="text-xs mt-1 text-gray-400 font-medium">
            Manage and fast-switch your saved Riot profiles
          </p>
        </div>

        {/* Right Actions: Search + Prominent Add Account Button */}
        <div className="flex items-center gap-3">
          <div
            className="flex items-center gap-2.5 px-3.5 py-2 rounded-xl transition-all focus-within:border-[#ff4655]/60 focus-within:shadow-[0_0_15px_rgba(255,70,85,0.15)]"
            style={{
              background: "rgba(22, 23, 34, 0.7)",
              border: "1px solid rgba(255, 255, 255, 0.08)",
              backdropFilter: "blur(8px)",
              width: 230,
            }}
          >
            <Search size={14} className="text-gray-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search accounts or Riot ID…"
              className="bg-transparent outline-none text-xs flex-1 text-white placeholder:text-gray-500 font-medium"
            />
          </div>

          <button
            onClick={onAddAccount}
            className="flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold text-white transition-all cursor-pointer shadow-[0_4px_16px_rgba(255,70,85,0.35)] hover:bg-[#ff5e6c] active:scale-95 bg-[#ff4655]"
          >
            <UserPlus size={14} />
            <span>Add Account</span>
          </button>
        </div>
      </div>

      {/* Account List */}
      <div className="flex-1 overflow-y-auto px-7 pb-8">
        {filtered.length === 0 ? (
          <EmptyState onAdd={onAddAccount} hasAccounts={accounts.length > 0} />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-4 items-start">
            <AnimatePresence>
              {filtered.map((account, idx) => (
                <AccountCard
                  key={account.id}
                  account={account}
                  isActive={account.id === activeId}
                  onSelect={() => onSelect(account.id)}
                  onLaunch={() => {
                    setProfileAccount(account);
                    onLaunch(account.id);
                  }}
                  onRemove={() => onRemove(account.id)}
                  onRefresh={() => onRefresh(account.id)}
                  launching={launchingId === account.id}
                  canMovePrev={!search && idx > 0}
                  canMoveNext={!search && idx < filtered.length - 1}
                  onMovePrev={() => onMove(account.id, "prev")}
                  onMoveNext={() => onMove(account.id, "next")}
                  onRelogin={onRelogin}
                  onUpdate={(updates) => onUpdate(account.id, updates)}
                  onOpenProfile={() => setProfileAccount(account)}
                  isDragTarget={dragOverId === account.id && draggedId !== account.id}
                  onDragStart={() => setDraggedId(account.id)}
                  onDragOver={(e) => {
                    e.preventDefault();
                    if (draggedId && draggedId !== account.id) {
                      setDragOverId(account.id);
                    }
                  }}
                  onDragLeave={() => {
                    if (dragOverId === account.id) setDragOverId(null);
                  }}
                  onDrop={() => {
                    if (draggedId && draggedId !== account.id) {
                      onReorder(draggedId, account.id);
                    }
                    setDraggedId(null);
                    setDragOverId(null);
                  }}
                  onDragEnd={() => {
                    setDraggedId(null);
                    setDragOverId(null);
                  }}
                />
              ))}
            </AnimatePresence>
          </div>
        )}
      </div>

      <AccountProfileModal
        account={profileAccount}
        isActive={profileAccount?.id === activeId}
        onClose={() => setProfileAccount(null)}
        onLaunch={() => {
          if (profileAccount) onLaunch(profileAccount.id);
        }}
        launching={launchingId === profileAccount?.id}
      />
    </div>
  );
}

function EmptyState({
  onAdd,
  hasAccounts,
}: {
  onAdd: () => void;
  hasAccounts: boolean;
}) {
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      className="flex flex-col items-center justify-center h-64 gap-4"
    >
      <div
        className="w-16 h-16 rounded-2xl flex items-center justify-center"
        style={{
          background: "var(--color-bg-elevated)",
          border: "1px solid var(--color-border)",
        }}
      >
        {hasAccounts ? (
          <Search size={24} style={{ color: "var(--color-text-muted)" }} />
        ) : (
          <Users size={24} style={{ color: "var(--color-text-muted)" }} />
        )}
      </div>
      <div className="text-center">
        <p
          className="font-semibold text-sm"
          style={{ color: "var(--color-text-primary)" }}
        >
          {hasAccounts ? "No results found" : "No accounts yet"}
        </p>
        <p className="text-xs mt-1" style={{ color: "var(--color-text-muted)" }}>
          {hasAccounts
            ? "Try a different search term"
            : "Add your first Riot account to get started"}
        </p>
      </div>
      {!hasAccounts && (
        <button
          onClick={onAdd}
          className="px-4 py-2 rounded-xl text-sm font-bold flex items-center gap-2 transition-all cursor-pointer shadow-lg"
          style={{ background: "var(--color-riot-red)", color: "#fff" }}
        >
          <Sparkles size={14} />
          Add Account
        </button>
      )}
    </motion.div>
  );
}
