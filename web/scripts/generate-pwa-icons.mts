/**
 * Generates home-screen icons for the installable storefront and admin apps from src/app/icon.png.
 * Run manually when the logo changes (`npm run icons:pwa`); the output is committed.
 * - Storefront: the icon as is, plus a maskable version (art at 75% on its own background colour,
 *   so Android's circle/squircle crop never cuts into the आ).
 * - Admin: a gold आ on deep emerald, so the two home-screen icons are easy to tell apart.
 *   The white glyph has full blue while the green background has almost none, so the blue
 *   channel works as an anti-aliased mask for painting the glyph gold.
 */
import sharp from "sharp";
import { mkdir } from "node:fs/promises";
import path from "node:path";

const SOURCE = path.join(process.cwd(), "src", "app", "icon.png");
const OUT_DIR = path.join(process.cwd(), "public", "icons");
const ADMIN_APPLE_ICON = path.join(process.cwd(), "src", "app", "admin", "apple-icon.png");
const GOLD = "#b8893b";
const EMERALD = "#1f4d3a";
const MASKABLE_SCALE = 0.75;

type Rgb = { r: number; g: number; b: number };

/** The icon's background colour, sampled near the top-left corner */
async function backgroundColour(): Promise<Rgb> {
  const { data } = await sharp(SOURCE)
    .extract({ left: 2, top: 2, width: 1, height: 1 })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { r: data[0] ?? 0, g: data[1] ?? 0, b: data[2] ?? 0 };
}

/** Storefront art scaled to `scale` of the canvas, centred on a solid background */
async function storefrontPadded(size: number, scale: number, background: Rgb, file: string): Promise<void> {
  const inner = Math.round(size * scale);
  const art = await sharp(SOURCE).resize(inner, inner).toBuffer();
  await sharp({ create: { width: size, height: size, channels: 3, background } })
    .composite([{ input: art, gravity: "center" }])
    .png({ compressionLevel: 9 })
    .toFile(file);
}

/** Admin icon: the glyph painted gold, scaled to `scale` of the canvas, on deep emerald */
async function adminIcon(size: number, scale: number, file: string): Promise<void> {
  const inner = Math.round(size * scale);
  const mask = await sharp(SOURCE).resize(inner, inner).extractChannel("blue").png().toBuffer();
  const glyph = await sharp({ create: { width: inner, height: inner, channels: 3, background: GOLD } })
    .joinChannel(mask)
    .png()
    .toBuffer();
  await sharp({ create: { width: size, height: size, channels: 3, background: EMERALD } })
    .composite([{ input: glyph, gravity: "center" }])
    .png({ compressionLevel: 9 })
    .toFile(file);
}

async function main(): Promise<void> {
  await mkdir(OUT_DIR, { recursive: true });
  const background = await backgroundColour();

  for (const size of [192, 512]) {
    await sharp(SOURCE)
      .resize(size, size)
      .png({ compressionLevel: 9 })
      .toFile(path.join(OUT_DIR, `icon-${size}.png`));
    await adminIcon(size, 1, path.join(OUT_DIR, `admin-icon-${size}.png`));
  }

  await storefrontPadded(512, MASKABLE_SCALE, background, path.join(OUT_DIR, "icon-maskable-512.png"));
  await adminIcon(512, MASKABLE_SCALE, path.join(OUT_DIR, "admin-icon-maskable-512.png"));
  await adminIcon(180, 1, ADMIN_APPLE_ICON);

  console.log("PWA icons written to public/icons and src/app/admin/apple-icon.png");
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
