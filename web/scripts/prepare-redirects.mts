/**
 * Runs before `next build`.
 * Writes public/_redirects so product links shared before a rename keep working:
 * every old slug gets a 301 to the product's current page. Cloudflare Pages reads this file.
 * RLS only returns visible products to the publishable key, so nothing redirects to a missing page.
 */
import { createClient } from "@supabase/supabase-js";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";

const REDIRECTS_PATH = path.join(process.cwd(), "public", "_redirects");
const MAX_STATIC_REDIRECTS = 2000; // Cloudflare Pages limit for static redirects

const historySchema = z.array(
  z.object({
    old_slug: z.string().min(1),
    product_id: z.string().min(1),
  }),
);

const productsSchema = z.array(
  z.object({
    id: z.string().min(1),
    slug: z.string().min(1),
  }),
);

async function main(): Promise<void> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !publishableKey) {
    throw new Error("Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
  }

  const supabase = createClient(url, publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const [historyResult, productsResult] = await Promise.all([
    supabase.from("product_slug_history").select("old_slug, product_id").order("old_slug"),
    supabase.from("products").select("id, slug"),
  ]);
  if (historyResult.error) {
    throw new Error(`Could not read product_slug_history: ${historyResult.error.message}`);
  }
  if (productsResult.error) {
    throw new Error(`Could not read products: ${productsResult.error.message}`);
  }

  const history = historySchema.parse(historyResult.data);
  const currentSlugById = new Map(
    productsSchema.parse(productsResult.data).map((product) => [product.id, product.slug]),
  );

  const lines: string[] = [];
  for (const { old_slug: oldSlug, product_id: productId } of history) {
    const currentSlug = currentSlugById.get(productId);
    if (!currentSlug || currentSlug === oldSlug) continue;
    lines.push(`/shop/${oldSlug} /shop/${currentSlug}/ 301`);
    lines.push(`/shop/${oldSlug}/ /shop/${currentSlug}/ 301`);
  }

  if (lines.length > MAX_STATIC_REDIRECTS) {
    throw new Error(`Too many redirects (${lines.length}); Cloudflare Pages allows ${MAX_STATIC_REDIRECTS}`);
  }

  await writeFile(REDIRECTS_PATH, lines.length > 0 ? `${lines.join("\n")}\n` : "", "utf8");
  console.log(`Redirects: ${lines.length / 2} old product link(s) written to public/_redirects`);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
