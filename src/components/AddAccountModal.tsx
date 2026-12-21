import { useState, useEffect, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { X, UserPlus, LogIn, Download, Loader2, AlertCircle, AlertTriangle, CheckCircle2, Info } from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import type { FetchedAccountData } from "../types/account";

interface CaptureResult {
  profileId: string;
  data: FetchedAccountData;
}

interface AddAccountModalProps {
  open: boolean;
  onClose: () => void;
  riotClientPath: string;
  onCaptured: (profileId: string, data: FetchedAccountData, nickname?: string) => void;
}

export function AddAccountModal({ open, onClose, riotClientPath, onCaptured }: AddAccountModalProps) {
  const [nickname, setNickname] = useState("");
  const [loading, setLoading] = useState<"capture" | "fresh" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [step, setStep] = useState<"idle" | "waiting" | "importing">("idle");
  const pollRef = useRef<number | null>(null);

  const stopPolling = () => {
    if (pollRef.current !== null) {
      window.clearInterval(pollRef.current);
      pollRef.current = null;
    }
    setStep("idle");
  };

  useEffect(() => {
    if (!open) {
      stopPolling();
      setError(null);
      setNickname("");
    }
    return () => stopPolling();
  }, [open]);

  // "Import Currently Signed-In Account" — Riot Client must already be open and signed in
  const handleCapture = async () => {
    setError(null);
    setLoading("capture");
    setStep("importing");
    try {
      const res = await invoke<CaptureResult>("capture_current_account", {
        fallbackRegion: null,
      });
      stopPolling();
      onCaptured(res.profileId, res.data, nickname);
      onClose();
    } catch (err) {
      const msg = typeof err === "string" ? err : String(err);
      setError(msg);
      setStep("idle");
    } finally {
      setLoading(null);
    }
  };

  // "Sign In to New Account" — clears session, opens Riot Client, auto-polls for completed login
  const handleFreshLogin = async () => {
    setError(null);
    setLoading("fresh");
    try {
      await invoke("open_fresh_riot_login", {
        customPath: riotClientPath || null,
      });
      setLoading(null);
      setStep("waiting");

      // Poll every 2s: check for session → auto-import
      pollRef.current = window.setInterval(async () => {
        try {
          const hasSession = await invoke<boolean>("check_active_riot_session");
          if (!hasSession) return;

          // Session detected → auto-capture
          setStep("importing");
          const res = await invoke<CaptureResult>("capture_current_account", {
            fallbackRegion: null,
          });
          stopPolling();
          onCaptured(res.profileId, res.data, nickname);
          onClose();
        } catch {
          // Keep waiting — Riot Client might still be loading
        }
      }, 2000);
    } catch (err) {
      setLoading(null);
      setStep("idle");
      setError(typeof err === "string" ? err : String(err));
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => { stopPolling(); onClose(); }}
            className="fixed inset-0 z-40"
            style={{ background: "rgba(0,0,0,0.65)", backdropFilter: "blur(4px)" }}
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 20 }}
            transition={{ type: "spring", stiffness: 400, damping: 30 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4"
            style={{ pointerEvents: "none" }}
          >
            <div
              className="w-full max-w-md rounded-2xl overflow-hidden"
              style={{
                background: "var(--color-bg-card)",
                border: "1px solid var(--color-border)",
                pointerEvents: "all",
              }}
            >
              {/* Header */}
              <div className="flex items-center justify-between px-5 py-4" style={{ borderBottom: "1px solid var(--color-border-subtle)" }}>
                <div className="flex items-center gap-2">
                  <UserPlus size={16} style={{ color: "var(--color-riot-red)" }} />
                  <span className="font-bold text-sm">Add Riot Account</span>
                </div>
                <button
                  onClick={() => { stopPolling(); onClose(); }}
                  className="w-7 h-7 flex items-center justify-center rounded transition-colors hover:bg-white/5"
                  style={{ color: "var(--color-text-muted)" }}
                >
                  <X size={15} />
                </button>
              </div>

              <div className="p-5 flex flex-col gap-4">
                {/* Nickname */}
                <div className="flex flex-col gap-1.5">
                  <span className="text-xs font-semibold uppercase tracking-wider" style={{ color: "var(--color-text-muted)" }}>
                    Nickname (optional)
                  </span>
                  <input
                    value={nickname}
                    onChange={e => setNickname(e.target.value)}
                    placeholder="e.g. Main, Smurf, Alt"
                    className="w-full px-3 py-2 rounded-lg text-sm outline-none transition-colors"
                    style={{
                      background: "var(--color-bg-elevated)",
                      border: "1px solid var(--color-border)",
                      color: "var(--color-text-primary)",
                    }}
                  />
                </div>

                {/* Error */}
                {error && (
                  <div className="flex items-start gap-2 p-3 rounded-xl text-xs" style={{ background: "#ff465518", border: "1px solid #ff465544", color: "#ff7a85" }}>
                    <AlertCircle size={14} className="mt-0.5 shrink-0" />
                    <span>{error}</span>
                  </div>
                )}

                {/* Status: Waiting for login */}
                {step === "waiting" && (
                  <div className="flex items-start gap-2.5 p-3 rounded-xl text-xs" style={{ background: "#00c8b418", border: "1px solid #00c8b444", color: "#5ef2e2" }}>
                    <Loader2 size={15} className="mt-0.5 shrink-0 animate-spin" />
                    <div>
                      <p className="font-semibold">Waiting for Riot Client login…</p>
                      <p className="mt-0.5 opacity-80">
                        Sign in inside the Riot Client window and check &ldquo;Stay signed in&rdquo;.
                        Valet will auto-import your account as soon as you&apos;re in!
                      </p>
                    </div>
                  </div>
                )}

                {/* Status: Importing */}
                {step === "importing" && (
                  <div className="flex items-center gap-2.5 p-3 rounded-xl text-xs" style={{ background: "#c89b3c18", border: "1px solid #c89b3c44", color: "#e8c97a" }}>
                    <Loader2 size={15} className="shrink-0 animate-spin" />
                    <span className="font-semibold">Fetching account data from Riot…</span>
                  </div>
                )}

                {/* How-to hint */}
                {step === "idle" && !error && (
                  <div className="flex items-start gap-2 p-3 rounded-xl text-xs" style={{ background: "#ffffff08", border: "1px solid #ffffff10", color: "var(--color-text-muted)" }}>
                    <Info size={13} className="mt-0.5 shrink-0" />
                    <div>
                      <p><strong style={{ color: "var(--color-text-secondary)" }}>Already signed in to Riot Client?</strong> Click &ldquo;Import&rdquo; below.</p>
                      <p className="mt-1"><strong style={{ color: "var(--color-text-secondary)" }}>Adding a new account?</strong> Click &ldquo;Sign In&rdquo; — it&apos;ll open Riot Client and auto-import.</p>
                    </div>
                  </div>
                )}

                {/* Buttons */}
                <div className="flex flex-col gap-2 pt-1">
                  <button
                    onClick={handleFreshLogin}
                    disabled={loading !== null}
                    className="w-full py-2.5 rounded-xl font-bold text-sm flex items-center justify-center gap-2 transition-all disabled:opacity-50"
                    style={{ background: "#ff4655", color: "#fff" }}
                  >
                    {loading === "fresh" ? <Loader2 size={15} className="animate-spin" /> : <LogIn size={15} />}
                    {step === "waiting" ? "Re-open Riot Client" : "Sign In to New Account"}
                  </button>
                  <p className="flex items-center justify-center gap-1.5 text-[11px] text-amber-300/90 text-center">
                    <AlertTriangle size={12} className="shrink-0" />
                    <span>This will log out of your current logged-in account.</span>
                  </p>

                  <button
                    onClick={handleCapture}
                    disabled={loading !== null}
                    className="w-full py-2.5 rounded-xl font-semibold text-xs flex items-center justify-center gap-2 transition-all disabled:opacity-50"
                    style={{
                      background: "var(--color-bg-elevated)",
                      color: "var(--color-text-secondary)",
                      border: "1px solid var(--color-border)",
                    }}
                  >
                    {loading === "capture" ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
                    {loading === "capture" ? "Importing…" : "Import Currently Signed-In Account"}
                  </button>
                </div>

                <div className="flex items-center gap-1.5 text-[11px]" style={{ color: "var(--color-text-muted)" }}>
                  <CheckCircle2 size={12} style={{ color: "var(--color-riot-teal)" }} />
                  <span>Works with 2FA, Google/Apple login &amp; zero Vanguard risk.</span>
                </div>
              </div>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
