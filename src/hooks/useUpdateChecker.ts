import { useState, useEffect, useCallback } from "react";
import { getVersion } from "@tauri-apps/api/app";

const GITHUB_LATEST_RELEASE_API =
  "https://api.github.com/repos/V1n33tLabs/Valet/releases/latest";

export interface UpdateInfo {
  checking: boolean;
  updateAvailable: boolean;
  currentVersion: string;
  latestVersion: string | null;
  downloadUrl: string | null;
  releaseUrl: string | null;
  error: string | null;
  dismissed: boolean;
}

function parseSemver(v: string): number[] {
  return v
    .replace(/^v/i, "")
    .split("-")[0]
    .split(".")
    .map((n) => parseInt(n, 10) || 0);
}

function isNewerVersion(latest: string, current: string): boolean {
  const a = parseSemver(latest);
  const b = parseSemver(current);
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const av = a[i] ?? 0;
    const bv = b[i] ?? 0;
    if (av > bv) return true;
    if (av < bv) return false;
  }
  return false;
}

export function useUpdateChecker() {
  const [state, setState] = useState<UpdateInfo>({
    checking: false,
    updateAvailable: false,
    currentVersion: "",
    latestVersion: null,
    downloadUrl: null,
    releaseUrl: null,
    error: null,
    dismissed: false,
  });

  const checkForUpdates = useCallback(async (manual = false) => {
    setState((prev) => ({
      ...prev,
      checking: true,
      error: null,
      dismissed: manual ? false : prev.dismissed,
    }));

    let current = "";
    try {
      current = await getVersion();
    } catch {
      // Fallback if running outside Tauri
    }

    try {
      const resp = await fetch(GITHUB_LATEST_RELEASE_API, {
        headers: { Accept: "application/vnd.github+json" },
      });
      if (!resp.ok) {
        throw new Error(`GitHub API returned ${resp.status}`);
      }
      const data = await resp.json();
      const tag: string = data.tag_name ?? "";
      const latest = tag.replace(/^v/i, "");
      const newer = latest && current ? isNewerVersion(latest, current) : false;

      const assets: Array<{ name: string; browser_download_url: string }> =
        Array.isArray(data.assets) ? data.assets : [];
      const exeAsset = assets.find(
        (a) => a.name.toLowerCase() === "valet.exe"
      );
      const setupAsset = assets.find((a) =>
        a.name.toLowerCase().endsWith("-setup.exe")
      );
      const downloadUrl =
        exeAsset?.browser_download_url ??
        setupAsset?.browser_download_url ??
        data.html_url ??
        null;

      setState({
        checking: false,
        updateAvailable: newer,
        currentVersion: current,
        latestVersion: latest || null,
        downloadUrl,
        releaseUrl: data.html_url ?? null,
        error: null,
        dismissed: false,
      });
    } catch (err) {
      setState((prev) => ({
        ...prev,
        checking: false,
        currentVersion: current,
        error: manual
          ? err instanceof Error
            ? err.message
            : "Failed to check for updates"
          : null,
      }));
    }
  }, []);

  useEffect(() => {
    checkForUpdates(false);
  }, [checkForUpdates]);

  const dismiss = useCallback(() => {
    setState((prev) => ({ ...prev, dismissed: true }));
  }, []);

  return { ...state, checkForUpdates, dismiss };
}
