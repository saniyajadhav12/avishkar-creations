"use client";

import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { cardClass, inputClass } from "@/components/admin/form-styles";
import { PhotoViewer } from "@/components/admin/photo-viewer";
import { photoFocusRing, SmallButton } from "@/components/admin/product-photos";
import { buttonStyles } from "@/components/button-styles";

/** A photo chosen for a new product, held in the browser until the product is saved */
export type PendingPhoto = {
  key: string;
  file: File;
  previewUrl: string;
  altText: string;
};

type PendingPhotosProps = {
  photos: PendingPhoto[];
  onChange: (photos: PendingPhoto[]) => void;
  disabled: boolean;
};

function newKey(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Photo picker for a new product. Photos are previewed straight from the phone (nothing is uploaded yet);
 * the product form uploads them, in this order, when "Save product" is tapped.
 */
export function PendingPhotos({ photos, onChange, disabled }: PendingPhotosProps) {
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);

  // Free the in-memory previews when leaving the page
  const latest = useRef(photos);
  useEffect(() => {
    latest.current = photos;
  }, [photos]);
  useEffect(
    () => () => {
      for (const photo of latest.current) URL.revokeObjectURL(photo.previewUrl);
    },
    [],
  );

  function handleFiles(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []).filter((file) => file.type.startsWith("image/"));
    event.target.value = ""; // allow choosing the same photo again
    if (files.length === 0) return;
    const added = files.map((file) => ({ key: newKey(), file, previewUrl: URL.createObjectURL(file), altText: "" }));
    onChange([...photos, ...added]);
  }

  function move(index: number, offset: -1 | 1) {
    const target = index + offset;
    if (target < 0 || target >= photos.length) return;
    const reordered = [...photos];
    [reordered[index], reordered[target]] = [reordered[target], reordered[index]];
    onChange(reordered);
  }

  function remove(photo: PendingPhoto) {
    URL.revokeObjectURL(photo.previewUrl);
    setViewerIndex(null);
    onChange(photos.filter((item) => item.key !== photo.key));
  }

  function editAlt(key: string, altText: string) {
    onChange(photos.map((photo) => (photo.key === key ? { ...photo, altText } : photo)));
  }

  return (
    <section className={`${cardClass} flex flex-col gap-5`}>
      <div className="flex flex-col gap-1">
        <h2 className="text-2xl">Photos</h2>
        <p className="text-sm text-fg-muted">
          Start with photos. The first one is the main photo in the shop. Tap a photo to see it full size. Photos
          upload when you tap “Save product.”
        </p>
      </div>

      {photos.length === 0 && <p className="text-sm text-fg-muted">No photos chosen yet.</p>}

      {photos.length > 0 && (
        <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3">
          {photos.map((photo, index) => (
            <li key={photo.key} className="flex flex-col gap-2">
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setViewerIndex(index)}
                  aria-label={`View photo ${index + 1} full size`}
                  className={`block w-full rounded-xl ${photoFocusRing}`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- local preview of a photo not uploaded yet */}
                  <img src={photo.previewUrl} alt="" className="aspect-square w-full rounded-xl object-cover" />
                </button>
                {index === 0 && (
                  <span className="pointer-events-none absolute top-2 left-2 rounded-full bg-primary px-2.5 py-0.5 text-xs text-on-primary">
                    Main photo
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1">
                <SmallButton
                  label={`Move photo ${index + 1} earlier`}
                  onClick={() => move(index, -1)}
                  disabled={disabled || index === 0}
                >
                  ←
                </SmallButton>
                <SmallButton
                  label={`Move photo ${index + 1} later`}
                  onClick={() => move(index, 1)}
                  disabled={disabled || index === photos.length - 1}
                >
                  →
                </SmallButton>
                <button
                  type="button"
                  onClick={() => remove(photo)}
                  disabled={disabled}
                  className={`ml-auto inline-flex min-h-11 items-center rounded-full px-3 text-sm text-badge hover:underline disabled:opacity-40 ${photoFocusRing}`}
                >
                  Remove
                </button>
              </div>
              <label htmlFor={`pending-alt-${photo.key}`} className="text-xs text-fg-muted">
                Photo description (optional)
              </label>
              <input
                id={`pending-alt-${photo.key}`}
                value={photo.altText}
                onChange={(event) => editAlt(photo.key, event.target.value)}
                placeholder="e.g. Close-up of the beadwork"
                maxLength={200}
                disabled={disabled}
                className={`${inputClass} min-h-11 text-sm`}
              />
            </li>
          ))}
        </ul>
      )}

      {/* On phones, accept="image/*" offers both the camera and the photo gallery */}
      <label
        className={`${buttonStyles.primary} cursor-pointer self-start focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent-line ${
          disabled ? "pointer-events-none opacity-60" : ""
        }`}
      >
        <input type="file" accept="image/*" multiple onChange={handleFiles} disabled={disabled} className="sr-only" />
        + Add photos
      </label>
      <p className="-mt-2 text-xs text-fg-muted">On your phone, you can take a new photo or choose from your gallery.</p>

      <PhotoViewer
        photos={photos.map((photo, index) => ({ src: photo.previewUrl, alt: photo.altText || `Photo ${index + 1}` }))}
        index={viewerIndex}
        onIndexChange={setViewerIndex}
      />
    </section>
  );
}
