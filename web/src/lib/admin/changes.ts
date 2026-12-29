/**
 * Unpublished catalog changes for the admin's Publish card. Database triggers record each change
 * in change_log (readable by admins only); this turns them into short, readable lines.
 */
import { z } from "zod";
import { formatDateRange, formatPriceInr } from "@/lib/format";
import { getBrowserSupabase } from "@/lib/supabase/browser";

const valuesSchema = z.record(z.string(), z.unknown()).nullable();

const changeSchema = z.object({
  id: z.number(),
  table_name: z.string(),
  action: z.string(),
  record_id: z.string().nullable(),
  label: z.string().nullable(),
  old_values: valuesSchema,
  new_values: valuesSchema,
});

type Change = z.infer<typeof changeSchema>;
type Values = Record<string, unknown>;

export type ChangeSection = { title: string; items: string[] };
export type PendingChanges = { upToId: number | null; count: number; sections: ChangeSection[] };

const PRODUCT_TABLES = new Set(["products", "product_images", "product_colors", "product_materials"]);
const OPTION_TABLES = new Set(["categories", "colors", "materials"]);
const OPTION_WORD: Record<string, string> = { categories: "category", colors: "colour", materials: "material" };
const OPTION_PLURAL: Record<string, string> = { categories: "categories", colors: "colours", materials: "materials" };

const quote = (value: string) => `“${value}”`;
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

function number(value: unknown): number | null {
  return typeof value === "number" ? value : null;
}

function groupBy(changes: Change[], key: (change: Change) => string | null): Change[][] {
  const groups = new Map<string, Change[]>();
  for (const change of changes) {
    const k = key(change);
    if (!k) continue;
    groups.set(k, [...(groups.get(k) ?? []), change]);
  }
  return [...groups.values()];
}

function latestLabel(changes: Change[], fallback: string): string {
  return [...changes].reverse().find((change) => change.label)?.label ?? fallback;
}

/** Colour/material tags are rewritten on save, so only the net additions and removals are shown */
function netTags(changes: Change[], table: string, word: string): string | null {
  const counts = new Map<string, number>();
  for (const change of changes) {
    if (change.table_name !== table) continue;
    const name = text(change.new_values?.option);
    if (!name) continue;
    const delta = change.action === "insert" ? 1 : change.action === "delete" ? -1 : 0;
    counts.set(name, (counts.get(name) ?? 0) + delta);
  }
  const added = [...counts].filter(([, count]) => count > 0).map(([name]) => name);
  const removed = [...counts].filter(([, count]) => count < 0).map(([name]) => name);
  if (added.length === 0 && removed.length === 0) return null;
  const parts: string[] = [];
  if (added.length) parts.push(`added ${added.join(", ")}`);
  if (removed.length) parts.push(`removed ${removed.join(", ")}`);
  return `${word} ${parts.join(", ")}`;
}

function productDetailChanges(before: Values, after: Values, categoryNames: Map<string, string>): string[] {
  const parts: string[] = [];
  const oldName = text(before.name);
  if (oldName && before.name !== after.name) parts.push(`renamed from ${quote(oldName)}`);

  const oldPrice = number(before.price_inr);
  const newPrice = number(after.price_inr);
  if (oldPrice !== null && newPrice !== null && oldPrice !== newPrice) {
    parts.push(`price ${formatPriceInr(oldPrice)} → ${formatPriceInr(newPrice)}`);
  }

  if (before.category_id !== after.category_id) {
    const name = (id: unknown) => (typeof id === "string" ? categoryNames.get(id) : undefined) ?? "none";
    parts.push(`category ${name(before.category_id)} → ${name(after.category_id)}`);
  }
  if (before.description !== after.description) parts.push("description edited");
  if (before.slug !== after.slug) parts.push("web address changed");
  if (before.is_visible !== after.is_visible) parts.push(after.is_visible ? "shown in the shop" : "hidden from the shop");
  if (before.is_sold_out !== after.is_sold_out) parts.push(after.is_sold_out ? "marked sold out" : "back in stock");
  if (before.is_featured !== after.is_featured) {
    parts.push(after.is_featured ? "featured on the home page" : "no longer featured");
  }
  if (typeof before.is_new === "boolean" && typeof after.is_new === "boolean" && before.is_new !== after.is_new) {
    parts.push(after.is_new ? "marked as new" : "no longer new");
  }
  return parts;
}

function summarizeProducts(changes: Change[], categoryNames: Map<string, string>): string[] {
  const items: string[] = [];
  for (const list of groupBy(changes, (change) => change.record_id)) {
    const rows = list.filter((change) => change.table_name === "products");
    const name = latestLabel(list, "A product");
    const inserted = rows.find((change) => change.action === "insert");
    const updates = rows.filter((change) => change.action === "update");

    if (rows.some((change) => change.action === "delete")) {
      // Added and deleted before publishing: nothing changes on the live site
      if (!inserted) items.push(`Deleted ${quote(name)}`);
      continue;
    }

    const photos = list.filter((change) => change.table_name === "product_images");
    const photosAdded = photos.filter((change) => change.action === "insert").length;
    const photosRemoved = photos.filter((change) => change.action === "delete").length;

    if (inserted) {
      const latest = updates.at(-1)?.new_values ?? inserted.new_values ?? {};
      const price = number(latest.price_inr);
      let line = `Added ${quote(name)}`;
      if (price !== null) line += ` (${formatPriceInr(price)})`;
      const netPhotos = photosAdded - photosRemoved;
      if (netPhotos > 0) line += ` with ${plural(netPhotos, "photo")}`;
      if (latest.is_visible === false) line += ", hidden for now";
      items.push(line);
      continue;
    }

    const parts =
      updates.length > 0
        ? productDetailChanges(updates[0].old_values ?? {}, updates.at(-1)?.new_values ?? {}, categoryNames)
        : [];
    if (photosAdded) parts.push(`${plural(photosAdded, "photo")} added`);
    if (photosRemoved) parts.push(`${plural(photosRemoved, "photo")} removed`);
    if (photos.some((change) => change.action === "main_photo")) parts.push("main photo changed");
    const colours = netTags(list, "product_colors", "colours");
    const materials = netTags(list, "product_materials", "materials");
    if (colours) parts.push(colours);
    if (materials) parts.push(materials);

    if (parts.length > 0) items.push(`${quote(name)}: ${parts.join(" · ")}`);
  }
  return items;
}

function summarizeOptions(changes: Change[]): string[] {
  const items: string[] = [];
  const reordered = new Set<string>();
  const regular = changes.filter((change) => {
    if (change.action !== "reorder") return true;
    reordered.add(change.table_name);
    return false;
  });

  for (const list of groupBy(regular, (change) => `${change.table_name}:${change.record_id}`)) {
    const word = OPTION_WORD[list[0].table_name] ?? "option";
    const name = latestLabel(list, word);
    const inserted = list.some((change) => change.action === "insert");
    const deleted = list.some((change) => change.action === "delete");
    if (inserted && deleted) continue;
    if (inserted) {
      items.push(`Added ${word} ${quote(name)}`);
      continue;
    }
    if (deleted) {
      items.push(`Deleted ${word} ${quote(name)}`);
      continue;
    }
    const renames = list.filter((change) => text(change.old_values?.name));
    const from = text(renames[0]?.old_values?.name);
    const to = text(renames.at(-1)?.new_values?.name);
    if (from && to && from !== to) items.push(`Renamed ${word} ${quote(from)} → ${quote(to)}`);
    if (list.some((change) => change.new_values && "hex" in change.new_values)) {
      items.push(`Changed the swatch for ${quote(name)}`);
    }
  }

  for (const table of reordered) items.push(`Reordered ${OPTION_PLURAL[table] ?? table}`);
  return items;
}

function summarizeExhibitions(changes: Change[]): string[] {
  const items: string[] = [];
  for (const list of groupBy(changes, (change) => change.record_id)) {
    const name = latestLabel(list, "An exhibition");
    const inserted = list.find((change) => change.action === "insert");
    const deleted = list.some((change) => change.action === "delete");
    const updates = list.filter((change) => change.action === "update");
    if (inserted && deleted) continue;
    if (deleted) {
      items.push(`Removed ${quote(name)}`);
      continue;
    }
    if (inserted) {
      const latest = updates.at(-1)?.new_values ?? inserted.new_values ?? {};
      const start = text(latest.start_date);
      const end = text(latest.end_date);
      const city = text(latest.city);
      const details = [start && end ? formatDateRange(start, end) : null, city].filter(Boolean).join(", ");
      items.push(`Added ${quote(name)}${details ? ` (${details})` : ""}`);
      continue;
    }
    if (updates.length === 0) continue;
    const before = updates[0].old_values ?? {};
    const after = updates.at(-1)?.new_values ?? {};
    const parts: string[] = [];
    const oldTitle = text(before.title);
    if (oldTitle && before.title !== after.title) parts.push(`renamed from ${quote(oldTitle)}`);
    if (before.start_date !== after.start_date || before.end_date !== after.end_date) parts.push("dates changed");
    if (before.venue !== after.venue || before.city !== after.city) parts.push("venue changed");
    if (before.notes !== after.notes) parts.push("notes edited");
    if (parts.length > 0) items.push(`${quote(name)}: ${parts.join(" · ")}`);
  }
  return items;
}

export async function loadPendingChanges(): Promise<PendingChanges> {
  const supabase = getBrowserSupabase();
  const [changesResult, categoriesResult] = await Promise.all([
    supabase
      .from("change_log")
      .select("id, table_name, action, record_id, label, old_values, new_values")
      .is("published_at", null)
      .order("id"),
    supabase.from("categories").select("id, name"),
  ]);
  if (changesResult.error) throw changesResult.error;
  if (categoriesResult.error) throw categoriesResult.error;

  const changes = z.array(changeSchema).parse(changesResult.data);
  const categoryNames = new Map(
    z
      .array(z.object({ id: z.union([z.string(), z.number()]), name: z.string() }))
      .parse(categoriesResult.data)
      .map((category) => [String(category.id), category.name]),
  );

  const sections: ChangeSection[] = [
    {
      title: "Products",
      items: summarizeProducts(
        changes.filter((change) => PRODUCT_TABLES.has(change.table_name)),
        categoryNames,
      ),
    },
    { title: "Exhibitions", items: summarizeExhibitions(changes.filter((change) => change.table_name === "exhibitions")) },
    {
      title: "Categories, colours & materials",
      items: summarizeOptions(changes.filter((change) => OPTION_TABLES.has(change.table_name))),
    },
  ].filter((section) => section.items.length > 0);

  return {
    upToId: changes.at(-1)?.id ?? null,
    count: sections.reduce((total, section) => total + section.items.length, 0),
    sections,
  };
}

/** Marks every change up to the given entry as published (checked as admin-only in the database) */
export async function markChangesPublished(upToId: number): Promise<void> {
  const { error } = await getBrowserSupabase().rpc("mark_changes_published", { up_to: upToId });
  if (error) throw error;
}
