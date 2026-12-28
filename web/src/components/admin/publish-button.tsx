"use client";

import { useEffect, useState } from "react";
import { cardClass, errorClass, successClass } from "@/components/admin/form-styles";
import { buttonStyles } from "@/components/button-styles";
import { loadPendingChanges, markChangesPublished, type ChangeSection, type PendingChanges } from "@/lib/admin/changes";
import { getBrowserSupabase } from "@/lib/supabase/browser";

const PUBLISH_URL = process.env.NEXT_PUBLIC_PUBLISH_URL;

// After a successful publish, the button rests briefly so repeated taps don't start several builds
const COOLDOWN_MS = 60_000;
// Builds usually take about 2 minutes; after 3, the message says the changes should be live
const LIVE_AFTER_MS = 180_000;

type Phase =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "reviewing"; pending: PendingChanges }
  | { status: "publishing"; pending: PendingChanges }
  | { status: "started"; at: Date; pending: PendingChanges }
  | { status: "live"; at: Date; pending: PendingChanges }
  | { status: "error"; message: string };

function timeOf(date: Date): string {
  return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function changesLabel(count: number): string {
  return `${count} ${count === 1 ? "change" : "changes"}`;
}

function ChangeList({ sections }: { sections: ChangeSection[] }) {
  return (
    <div className="flex max-h-80 flex-col gap-4 overflow-y-auto rounded-xl border border-border p-4">
      {sections.map((section) => (
        <div key={section.title} className="flex flex-col gap-2">
          <h3 className="font-sans text-xs font-medium tracking-[0.2em] text-fg-muted uppercase">{section.title}</h3>
          <ul className="flex list-disc flex-col gap-1 pl-5 text-sm">
            {section.items.map((item, index) => (
              <li key={`${index}-${item}`}>{item}</li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

/**
 * Shows what's waiting to be published, then sends the admin's login token to the publish Worker,
 * which checks it with Supabase and triggers a Cloudflare Pages rebuild (the deploy hook stays secret).
 */
export function PublishButton() {
  const [phase, setPhase] = useState<Phase>({ status: "idle" });
  const [pendingCount, setPendingCount] = useState<number | null>(null);
  const [coolingDown, setCoolingDown] = useState(false);

  useEffect(() => {
    loadPendingChanges()
      .then((pending) => setPendingCount(pending.count))
      .catch(() => setPendingCount(null));
  }, []);

  useEffect(() => {
    if (!coolingDown) return;
    const timer = setTimeout(() => setCoolingDown(false), COOLDOWN_MS);
    return () => clearTimeout(timer);
  }, [coolingDown]);

  // A few minutes after publishing, update the message so an open tab never shows a stale "in 2 minutes"
  useEffect(() => {
    if (phase.status !== "started") return;
    const { at, pending } = phase;
    const timer = setTimeout(() => setPhase({ status: "live", at, pending }), LIVE_AFTER_MS);
    return () => clearTimeout(timer);
  }, [phase]);

  async function review() {
    setPhase({ status: "loading" });
    try {
      const pending = await loadPendingChanges();
      setPendingCount(pending.count);
      setPhase({ status: "reviewing", pending });
    } catch {
      setPhase({ status: "error", message: "Couldn't load your changes. Check your internet connection and try again." });
    }
  }

  async function publish(pending: PendingChanges) {
    if (!PUBLISH_URL) return;
    setPhase({ status: "publishing", pending });

    const {
      data: { session },
    } = await getBrowserSupabase().auth.getSession();
    if (!session) {
      setPhase({ status: "error", message: "Please sign in again." });
      return;
    }

    try {
      const response = await fetch(`${PUBLISH_URL}/publish`, {
        method: "POST",
        headers: { Authorization: `Bearer ${session.access_token}` },
      });

      if (response.status === 202) {
        // Only now that the rebuild has started are the listed changes marked as published
        if (pending.upToId !== null) {
          await markChangesPublished(pending.upToId).catch((error: unknown) =>
            console.error("Published, but couldn't mark the changes as published:", error),
          );
        }
        setPendingCount(0);
        setPhase({ status: "started", at: new Date(), pending });
        setCoolingDown(true);
        return;
      }

      const body = (await response.json().catch(() => null)) as { error?: string } | null;
      setPhase({ status: "error", message: body?.error ?? "Couldn't start publishing. Please try again." });
    } catch {
      setPhase({
        status: "error",
        message: "Couldn't reach the publishing service. Check your internet connection and try again.",
      });
    }
  }

  if (!PUBLISH_URL) {
    return (
      <section className={cardClass}>
        <p className={errorClass}>Publishing isn&apos;t set up yet (NEXT_PUBLIC_PUBLISH_URL is missing).</p>
      </section>
    );
  }

  const reviewing = phase.status === "reviewing" || phase.status === "publishing";

  return (
    <section className={`${cardClass} flex flex-col gap-4`}>
      <div className="flex flex-col gap-1">
        <h2 className="text-2xl">Publish changes</h2>
        <p className="text-sm text-fg-muted">
          After adding or editing products, tap Publish to update the live website.
        </p>
      </div>

      {(phase.status === "idle" || phase.status === "loading" || phase.status === "error") && pendingCount !== null && (
        <p className="text-sm">
          {pendingCount === 0 ? "Everything is published." : `${changesLabel(pendingCount)} waiting to be published.`}
        </p>
      )}

      {reviewing &&
        (phase.pending.count === 0 ? (
          <p className="text-sm">No changes since the last publish.</p>
        ) : (
          <>
            <p className="text-sm font-medium">Ready to publish {changesLabel(phase.pending.count)}:</p>
            <ChangeList sections={phase.pending.sections} />
          </>
        ))}

      {phase.status === "started" && (
        <p role="status" className={successClass}>
          Build started at {timeOf(phase.at)}. Your changes will be live in about 2 minutes.
        </p>
      )}
      {phase.status === "live" && (
        <p role="status" className={successClass}>
          Published at {timeOf(phase.at)}. Your changes should now be live.
        </p>
      )}
      {(phase.status === "started" || phase.status === "live") && phase.pending.count > 0 && (
        <>
          <p className="text-sm font-medium">Published:</p>
          <ChangeList sections={phase.pending.sections} />
        </>
      )}
      {phase.status === "error" && (
        <p role="alert" className={errorClass}>
          {phase.message}
        </p>
      )}

      {reviewing ? (
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => publish(phase.pending)}
            disabled={phase.status === "publishing"}
            className={`${buttonStyles.primary} disabled:opacity-60`}
          >
            {phase.status === "publishing" ? "Publishing…" : phase.pending.count === 0 ? "Publish anyway" : "Publish now"}
          </button>
          <button
            type="button"
            onClick={() => setPhase({ status: "idle" })}
            disabled={phase.status === "publishing"}
            className={`${buttonStyles.secondary} disabled:opacity-60`}
          >
            Not yet
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={review}
          disabled={phase.status === "loading" || coolingDown}
          className={`${buttonStyles.primary} self-start disabled:opacity-60`}
        >
          {phase.status === "loading" ? "Checking…" : coolingDown ? "Published" : "Publish changes"}
        </button>
      )}
    </section>
  );
}
