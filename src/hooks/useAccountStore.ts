import { useState, useEffect, useCallback } from "react";
import type { Account, FetchedAccountData } from "../types/account";

const STORAGE_KEY = "assist_lite_accounts";
const ACTIVE_KEY = "assist_lite_active_account";
const RIOT_PATH_KEY = "assist_lite_riot_path";

function loadAccounts(): Account[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed: Account[] = raw ? JSON.parse(raw) : [];
    // Clear stale sessionExpired flags on fresh launch; real expiries surface on actual refresh/401.
    return parsed.map((a) => (a.sessionExpired ? { ...a, sessionExpired: false } : a));
  } catch {
    return [];
  }
}

function saveAccounts(accounts: Account[]) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(accounts));
}

export function useAccountStore() {
  const [accounts, setAccounts] = useState<Account[]>(loadAccounts);
  const [activeId, setActiveId] = useState<string | null>(
    () => localStorage.getItem(ACTIVE_KEY)
  );
  const [riotClientPath, setRiotClientPath] = useState<string>(
    () => localStorage.getItem(RIOT_PATH_KEY) ?? ""
  );

  useEffect(() => {
    saveAccounts(accounts);
  }, [accounts]);

  useEffect(() => {
    if (activeId) localStorage.setItem(ACTIVE_KEY, activeId);
    else localStorage.removeItem(ACTIVE_KEY);
  }, [activeId]);

  useEffect(() => {
    if (riotClientPath) localStorage.setItem(RIOT_PATH_KEY, riotClientPath);
  }, [riotClientPath]);

  const upsertCapturedAccount = useCallback((
    profileId: string,
    data: FetchedAccountData,
    nickname?: string,
    color?: string
  ) => {
    const overview = {
      level: data.level,
      xpProgress: data.xpProgress,
      rank: data.rank,
      vpBalance: data.vpBalance,
      radianiteBalance: data.radianiteBalance,
      kingdomCredits: data.kingdomCredits,
      playerCardUrl: data.playerCardUrl,
    };

    const defaultName = nickname?.trim() || data.riotId.split("#")[0] || "Account";

    setAccounts(prev => {
      const existing = prev.find(a => a.puuid === data.puuid);
      if (existing) {
        return prev.map(a =>
          a.puuid === data.puuid
            ? {
                ...a,
                profileId,
                displayName: nickname?.trim() || a.displayName,
                riotId: data.riotId,
                region: data.region,
                shard: data.shard,
                color: color ?? a.color,
                overview,
                sessionExpired: false,
                lastUpdated: new Date().toISOString(),
              }
            : a
        );
      }
      const id = crypto.randomUUID();
      const newAcc: Account = {
        id,
        profileId,
        displayName: defaultName,
        riotId: data.riotId,
        puuid: data.puuid,
        region: data.region,
        shard: data.shard,
        color: color ?? "#ff4655",
        overview,
        lastUpdated: new Date().toISOString(),
        addedAt: new Date().toISOString(),
      };
      return [...prev, newAcc];
    });
  }, []);

  const removeAccount = useCallback((id: string) => {
    setAccounts(prev => prev.filter(a => a.id !== id));
    setActiveId(prev => (prev === id ? null : prev));
  }, []);

  const updateAccount = useCallback((id: string, updates: Partial<Account>) => {
    setAccounts(prev =>
      prev.map(a =>
        a.id === id ? { ...a, ...updates, lastUpdated: new Date().toISOString() } : a
      )
    );
  }, []);

  const setActive = useCallback((id: string | null) => {
    setActiveId(id);
  }, []);

  const moveAccount = useCallback((id: string, direction: "prev" | "next") => {
    setAccounts(prev => {
      const idx = prev.findIndex(a => a.id === id);
      if (idx === -1) return prev;
      const targetIdx = direction === "prev" ? idx - 1 : idx + 1;
      if (targetIdx < 0 || targetIdx >= prev.length) return prev;
      const next = [...prev];
      const [item] = next.splice(idx, 1);
      next.splice(targetIdx, 0, item);
      return next;
    });
  }, []);

  const reorderAccounts = useCallback((fromId: string, toId: string) => {
    if (fromId === toId) return;
    setAccounts(prev => {
      const fromIdx = prev.findIndex(a => a.id === fromId);
      const toIdx = prev.findIndex(a => a.id === toId);
      if (fromIdx === -1 || toIdx === -1) return prev;
      const next = [...prev];
      const [item] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, item);
      return next;
    });
  }, []);

  const activeAccount = accounts.find(a => a.id === activeId) ?? null;

  return {
    accounts,
    activeId,
    activeAccount,
    riotClientPath,
    setRiotClientPath,
    upsertCapturedAccount,
    removeAccount,
    updateAccount,
    setActive,
    moveAccount,
    reorderAccounts,
  };
}
