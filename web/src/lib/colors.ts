import type { CSSProperties } from "react";

// Colour names that mean "many colours"; these show a rainbow swatch instead of a single colour
const MULTICOLOUR_NAMES = new Set(["multicolour", "multicolor", "multi-colour", "multi-color", "multi", "mixed"]);

const RAINBOW = "conic-gradient(#d64545, #e08a2e, #e3c33b, #4caf6a, #3b82c4, #8a5cc2, #d64545)";

export function isMulticolour(name: string): boolean {
  return MULTICOLOUR_NAMES.has(name.trim().toLowerCase());
}

/** Style for a colour dot: a rainbow for multicolour options, otherwise the colour's hex value */
export function swatchStyle(color: { name: string; hex?: string | null }): CSSProperties {
  return isMulticolour(color.name) ? { backgroundImage: RAINBOW } : { backgroundColor: color.hex ?? undefined };
}
