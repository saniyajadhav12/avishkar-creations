/**
 * AI suggestions sometimes say "golden" or "gold" even when told not to. Jewellery listings must not
 * imply real precious metal, so metal words are always rewritten to "gold-tone" / "silver-tone".
 * Capitalisation is kept, so names stay in Title Case ("Golden Discs" becomes "Gold-tone Discs").
 */
function keepCase(replacement: string) {
  return (match: string) =>
    match[0] === match[0].toUpperCase() ? `${replacement[0].toUpperCase()}${replacement.slice(1)}` : replacement;
}

export function honestMetals(text: string): string {
  return text
    .replace(/\bgolden(?:\s+metal)?\b/gi, keepCase("gold-tone"))
    .replace(/\bgold\b(?!-tone)/gi, keepCase("gold-tone"))
    .replace(/\bsilver\b(?!-tone)/gi, keepCase("silver-tone"));
}
