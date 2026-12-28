"use client";

import { useSyncExternalStore } from "react";
import { buttonStyles } from "@/components/button-styles";
import { CameraIcon } from "@/components/icons";
import { Reveal } from "@/components/reveal";
import { formatDateRange } from "@/lib/format";
import { indiaToday } from "@/lib/india-date";
import { site } from "@/lib/site";

export type ExhibitionItem = {
  id: string | number;
  title: string;
  venue: string;
  city: string;
  start_date: string;
  end_date: string;
  notes: string | null;
};

type UpcomingExhibitionsProps = {
  exhibitions: ExhibitionItem[];
  variant: "home" | "contact";
};

const linkClass =
  "font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-line";

const noSubscription = () => () => {};

/** null while rendering the pre-built page, then India's date once the page runs in the browser */
function useIndiaToday(): string | null {
  return useSyncExternalStore(noSubscription, indiaToday, () => null);
}

/** Opens Google Maps searching for the venue (public exhibition venues only, never her home) */
function directionsUrl(venue: string, city: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${venue}, ${city}`)}`;
}

/**
 * Exhibitions were written into the page when the site was last published. So that a finished
 * exhibition disappears right after its last day ends in India (without a rebuild), the browser
 * leaves out any whose end date is before today's date in India.
 */
export function UpcomingExhibitions({ exhibitions, variant }: UpcomingExhibitionsProps) {
  const today = useIndiaToday();
  const upcoming = today ? exhibitions.filter((exhibition) => exhibition.end_date >= today) : exhibitions;

  if (variant === "home") {
    return upcoming.length > 0 ? (
      <ul className="mx-auto mt-14 grid max-w-4xl grid-cols-1 gap-6 sm:grid-cols-2">
        {upcoming.map((exhibition, index) => (
          <li key={exhibition.id}>
            <Reveal delay={index * 0.08} className="flex h-full flex-col gap-2 rounded-2xl border border-border bg-surface p-6">
              <p className="text-xs font-medium tracking-[0.2em] text-accent uppercase">
                {formatDateRange(exhibition.start_date, exhibition.end_date)}
              </p>
              <h3 className="font-display text-2xl">{exhibition.title}</h3>
              <p className="text-fg-muted">
                {exhibition.venue}, {exhibition.city}
              </p>
              {exhibition.notes && <p className="text-sm text-fg-muted">{exhibition.notes}</p>}
            </Reveal>
          </li>
        ))}
      </ul>
    ) : (
      <Reveal className="mx-auto mt-10 flex max-w-md flex-col items-center gap-6 text-center">
        <p className="text-fg-muted">
          No exhibitions are scheduled right now. Follow us on Instagram to hear about the next one.
        </p>
        <a href={site.instagramUrl} target="_blank" rel="noopener noreferrer" className={buttonStyles.secondary}>
          <CameraIcon />@{site.instagramHandle}
        </a>
      </Reveal>
    );
  }

  return upcoming.length > 0 ? (
    <ul className="flex flex-col gap-4">
      {upcoming.map((exhibition) => (
        <li key={exhibition.id} className="flex flex-col gap-2 rounded-2xl border border-border bg-surface-raised p-5">
          <p className="text-xs font-medium tracking-[0.2em] text-accent uppercase">
            {formatDateRange(exhibition.start_date, exhibition.end_date)}
          </p>
          <h3 className="font-display text-2xl">{exhibition.title}</h3>
          <p className="text-fg-muted">
            {exhibition.venue}, {exhibition.city}
          </p>
          {exhibition.notes && <p className="whitespace-pre-line text-sm text-fg-muted">{exhibition.notes}</p>}
          <a
            href={directionsUrl(exhibition.venue, exhibition.city)}
            target="_blank"
            rel="noopener noreferrer"
            className={`${linkClass} self-start text-sm`}
          >
            Get directions
          </a>
        </li>
      ))}
    </ul>
  ) : (
    <p className="text-fg-muted">
      No exhibitions are scheduled right now. Follow{" "}
      <a href={site.instagramUrl} target="_blank" rel="noopener noreferrer" className={linkClass}>
        @{site.instagramHandle}
      </a>{" "}
      to hear about the next one.
    </p>
  );
}
