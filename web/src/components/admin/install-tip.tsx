"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

/**
 * "Add to Home Screen" tip for the admin dashboard. Shown only on touch devices while the admin
 * is open in a browser tab (not as the installed app).
 * - Chrome/Android: uses the browser's install prompt when available, otherwise explains the menu.
 * - iPhone/iPad: there is no install prompt for sites, so it explains Share → Add to Home Screen.
 * "Not now" is remembered on this device.
 */

const DISMISS_KEY = "avishkar-admin-install-tip-dismissed";
const CHANGE_EVENT = "avishkar-install-tip-change";

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

type TipKind = "hidden" | "ios" | "other";

// Fallback when localStorage is blocked: still hide the tip for the rest of this visit
let dismissedThisVisit = false;

function isDismissed(): boolean {
  if (dismissedThisVisit) return true;
  try {
    return window.localStorage.getItem(DISMISS_KEY) === "1";
  } catch {
    return false;
  }
}

function dismiss(): void {
  dismissedThisVisit = true;
  try {
    window.localStorage.setItem(DISMISS_KEY, "1");
  } catch {
    // Storage unavailable: the in-memory flag above covers this visit
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

function readTipKind(): TipKind {
  const isInstalledApp =
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  if (isInstalledApp || isDismissed()) return "hidden";
  if (!window.matchMedia("(pointer: coarse)").matches) return "hidden";

  const ua = navigator.userAgent;
  const isIos = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  return isIos ? "ios" : "other";
}

function subscribe(onChange: () => void): () => void {
  const standaloneQuery = window.matchMedia("(display-mode: standalone)");
  standaloneQuery.addEventListener("change", onChange);
  window.addEventListener(CHANGE_EVENT, onChange);
  return () => {
    standaloneQuery.removeEventListener("change", onChange);
    window.removeEventListener(CHANGE_EVENT, onChange);
  };
}

const hiddenOnServer = (): TipKind => "hidden";

export function InstallTip() {
  const kind = useSyncExternalStore(subscribe, readTipKind, hiddenOnServer);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    function onBeforeInstallPrompt(event: Event) {
      event.preventDefault();
      setInstallPrompt(event as BeforeInstallPromptEvent);
    }
    function onInstalled() {
      setInstallPrompt(null);
      dismiss();
    }
    window.addEventListener("beforeinstallprompt", onBeforeInstallPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstallPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  if (kind === "hidden") return null;

  async function install() {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const { outcome } = await installPrompt.userChoice;
    // A saved prompt can only be shown once
    setInstallPrompt(null);
    if (outcome === "accepted") dismiss();
  }

  const canPrompt = kind === "other" && installPrompt !== null;

  return (
    <section
      aria-labelledby="install-tip-title"
      className="flex flex-col gap-3 rounded-2xl border border-border bg-surface-raised p-5"
    >
      <h2 id="install-tip-title" className="font-display text-2xl">
        Add the admin to your home screen
      </h2>
      <p className="text-sm text-fg-muted">
        {kind === "ios"
          ? "In Safari, tap the Share button (or ⋯ and then Share), then choose “Add to Home Screen”. The gold आ icon will open the dashboard in one tap."
          : canPrompt
            ? "Install it once and the gold आ icon will open the dashboard in one tap, like an app."
            : "In Chrome, open the menu (⋮) and choose “Add to Home screen” or “Install app”. The gold आ icon will open the dashboard in one tap."}
      </p>
      <div className="flex flex-wrap gap-3">
        {canPrompt ? (
          <button
            type="button"
            onClick={() => void install()}
            className="min-h-11 rounded-full bg-primary px-5 text-sm font-medium text-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-line"
          >
            Install app
          </button>
        ) : null}
        <button
          type="button"
          onClick={dismiss}
          className="min-h-11 rounded-full border border-border px-5 text-sm transition-colors hover:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-line"
        >
          Not now
        </button>
      </div>
    </section>
  );
}
