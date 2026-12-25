"use client";

import { useEffect, useRef } from "react";

export type ViewerPhoto = { src: string; alt: string };

type PhotoViewerProps = {
  photos: ViewerPhoto[];
  /** Index of the open photo, or null when closed */
  index: number | null;
  onIndexChange: (index: number | null) => void;
};

const controlClass =
  "inline-flex size-12 items-center justify-center rounded-full bg-white/15 text-2xl text-white hover:bg-white/25 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white";

/** Full-size photo viewer for the admin. Closes with ✕, Escape, or a tap outside the photo. */
export function PhotoViewer({ photos, index, onIndexChange }: PhotoViewerProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const current = index !== null ? (photos[index] ?? null) : null;
  const isOpen = current !== null;
  const count = photos.length;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (isOpen && !dialog.open) dialog.showModal();
    if (!isOpen && dialog.open) dialog.close();
  }, [isOpen]);

  function go(offset: number) {
    if (index === null || count < 2) return;
    onIndexChange((index + offset + count) % count);
  }

  function closeIfBackground(event: React.MouseEvent<HTMLElement>) {
    if (event.target === event.currentTarget) onIndexChange(null);
  }

  return (
    <dialog
      ref={dialogRef}
      aria-label="Photo viewer"
      onClose={() => onIndexChange(null)}
      onKeyDown={(event) => {
        if (event.key === "ArrowLeft") go(-1);
        if (event.key === "ArrowRight") go(1);
      }}
      className="m-0 h-full max-h-none w-full max-w-none bg-black/90 p-0 text-white backdrop:bg-black/60"
    >
      {current && index !== null && (
        <div className="flex h-full w-full flex-col" onClick={closeIfBackground}>
          <div className="flex items-center justify-between p-4">
            <p className="text-sm text-white/80" aria-live="polite">
              {count > 1 ? `Photo ${index + 1} of ${count}` : "Photo"}
            </p>
            <button type="button" onClick={() => onIndexChange(null)} aria-label="Close" className={controlClass}>
              ✕
            </button>
          </div>
          <div className="relative flex min-h-0 flex-1 items-center justify-center px-4 pb-8" onClick={closeIfBackground}>
            {/* eslint-disable-next-line @next/next/no-img-element -- admin preview (local file or Supabase Storage) */}
            <img src={current.src} alt={current.alt} className="max-h-full max-w-full rounded-lg object-contain" />
            {count > 1 && (
              <>
                <button
                  type="button"
                  onClick={() => go(-1)}
                  aria-label="Previous photo"
                  className={`${controlClass} absolute left-3`}
                >
                  ‹
                </button>
                <button
                  type="button"
                  onClick={() => go(1)}
                  aria-label="Next photo"
                  className={`${controlClass} absolute right-3`}
                >
                  ›
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </dialog>
  );
}
