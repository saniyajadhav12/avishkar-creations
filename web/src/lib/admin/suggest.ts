/** AI-suggested product name and description, via the Worker's admin-only /suggest route */
import imageCompression from "browser-image-compression";
import { getBrowserSupabase } from "@/lib/supabase/browser";
import { WORKER_URL } from "@/lib/worker";

export type ListingSuggestion = { name: string; description: string };

type SuggestInput = {
  photo: Blob;
  category: string;
  colours: string[];
  materials: string[];
};

/** A small JPEG copy of the photo (about 768px), so the request stays light on mobile data */
async function toJpegDataUrl(photo: Blob): Promise<string> {
  const file = photo instanceof File ? photo : new File([photo], "photo.jpg", { type: photo.type || "image/jpeg" });
  const small = await imageCompression(file, {
    maxWidthOrHeight: 768,
    maxSizeMB: 0.3,
    fileType: "image/jpeg",
    useWebWorker: true,
  });
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Couldn't read the photo."));
    reader.readAsDataURL(small);
  });
}

export async function suggestListing({ photo, category, colours, materials }: SuggestInput): Promise<ListingSuggestion> {
  if (!WORKER_URL) throw new Error("Suggestions aren't set up yet.");
  const {
    data: { session },
  } = await getBrowserSupabase().auth.getSession();
  if (!session) throw new Error("Please sign in again.");

  const image = await toJpegDataUrl(photo);

  let response: Response;
  try {
    response = await fetch(`${WORKER_URL}/suggest`, {
      method: "POST",
      headers: { Authorization: `Bearer ${session.access_token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ image, category, colours, materials }),
    });
  } catch {
    throw new Error("Couldn't reach the suggestion service. Check your internet connection and try again.");
  }

  const body = (await response.json().catch(() => null)) as {
    name?: unknown;
    description?: unknown;
    error?: unknown;
  } | null;
  if (!response.ok || typeof body?.name !== "string" || typeof body.description !== "string") {
    throw new Error(typeof body?.error === "string" ? body.error : "Couldn't create a suggestion. Please try again.");
  }
  return { name: body.name, description: body.description };
}
