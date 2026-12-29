/**
 * Pure filtering and sorting for the shop page, shared by the static fallback and the
 * interactive catalog. Kept free of React so it's easy to test.
 */
import type { CatalogProduct } from "@/lib/catalog";

export type FilterOption = { id: string; name: string; slug: string; count: number; hex?: string };

export type SortKey = "newest" | "price-asc" | "price-desc";

export const sortLabels: Record<SortKey, string> = {
  newest: "Newest",
  "price-asc": "Price: low to high",
  "price-desc": "Price: high to low",
};

export function isSortKey(value: string | null): value is SortKey {
  return value === "newest" || value === "price-asc" || value === "price-desc";
}

/** Price ranges offered in the filters (in rupees, inclusive). Adjust here as prices change. */
export const priceRanges = [
  { slug: "under-300", label: "Under ₹300", min: 0, max: 299 },
  { slug: "300-500", label: "₹300–₹500", min: 300, max: 500 },
  { slug: "500-1000", label: "₹500–₹1,000", min: 501, max: 1000 },
  { slug: "above-1000", label: "Above ₹1,000", min: 1001, max: Number.POSITIVE_INFINITY },
] as const;

export type PriceRange = (typeof priceRanges)[number];

export function findPriceRange(slug: string | null): PriceRange | null {
  return priceRanges.find((range) => range.slug === slug) ?? null;
}

export function inPriceRange(priceInr: number, range: PriceRange): boolean {
  return priceInr >= range.min && priceInr <= range.max;
}

export type ProductFilters = {
  category: string | null;
  colors: string[];
  materials: string[];
  /** Free-text search; every word must match */
  query?: string;
  /** Slug of a price range from priceRanges */
  price?: string | null;
};

/** Lowercase, without accents, so "Kundan" matches "kundan" */
function normalize(text: string): string {
  return text.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

/** Every word of the search must appear in the name, description, category, colours, or materials */
export function matchesQuery(product: CatalogProduct, query: string): boolean {
  const words = normalize(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const haystack = normalize(
    [
      product.name,
      product.description,
      product.category?.name ?? "",
      ...product.colors.map((color) => color.name),
      ...product.materials.map((material) => material.name),
    ].join(" "),
  );
  return words.every((word) => haystack.includes(word));
}

/** Options within a group match with OR; groups (and search and price) combine with AND */
export function filterProducts(products: CatalogProduct[], filters: ProductFilters): CatalogProduct[] {
  const range = findPriceRange(filters.price ?? null);
  return products.filter((product) => {
    if (filters.category && product.category?.slug !== filters.category) return false;
    if (filters.colors.length > 0 && !product.colors.some((c) => filters.colors.includes(c.slug))) {
      return false;
    }
    if (
      filters.materials.length > 0 &&
      !product.materials.some((m) => filters.materials.includes(m.slug))
    ) {
      return false;
    }
    if (range && !inPriceRange(product.priceInr, range)) return false;
    if (filters.query && !matchesQuery(product, filters.query)) return false;
    return true;
  });
}

/** Available pieces first, then by the chosen order */
export function sortProducts(products: CatalogProduct[], sort: SortKey): CatalogProduct[] {
  return [...products].sort((a, b) => {
    if (a.isSoldOut !== b.isSoldOut) return a.isSoldOut ? 1 : -1;
    if (sort === "price-asc") return a.priceInr - b.priceInr;
    if (sort === "price-desc") return b.priceInr - a.priceInr;
    return b.createdAt.localeCompare(a.createdAt);
  });
}
