"use client";

import { useEffect, useState } from "react";
import { site } from "@/lib/site";

type ShareButtonProps = {
  productName: string;
  slug: string;
  className?: string;
};

function ShareIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className="size-5">
      <path d="M12 3v12M7.5 7.5 12 3l4.5 4.5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" strokeLinecap="round" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className="size-5">
      <path d="m5 12.5 4.5 4.5L19 7.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * Shares a product: the phone's share sheet (WhatsApp, Instagram, Messages…) where available,
 * otherwise copies the link. The link shows the product photo preview when shared.
 */
export function ShareButton({ productName, slug, className = "" }: ShareButtonProps) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  async function share() {
    const url = `${site.url}/shop/${slug}/`;
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title: `${productName} · ${site.name}`, text: `${productName}, handmade by ${site.founder}`, url });
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      window.prompt("Copy this link:", url);
    }
  }

  return (
    <span className={`relative inline-flex ${className}`}>
      <button
        type="button"
        onClick={share}
        aria-label={copied ? "Link copied" : `Share ${productName}`}
        title={copied ? "Link copied" : "Share"}
        className="inline-flex size-11 items-center justify-center rounded-full border border-border bg-surface/90 text-fg shadow-sm transition-colors hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-line"
      >
        {copied ? <CheckIcon /> : <ShareIcon />}
      </button>
      {copied && (
        <span className="pointer-events-none absolute top-full right-0 mt-1 rounded-md bg-fg px-2 py-0.5 text-xs whitespace-nowrap text-surface">
          Link copied
        </span>
      )}
      <span className="sr-only" aria-live="polite">
        {copied ? "Link copied" : ""}
      </span>
    </span>
  );
}
