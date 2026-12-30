import type { Metadata, Viewport } from "next";
import { Cormorant_Garamond, DM_Sans, Tiro_Devanagari_Marathi } from "next/font/google";
import { themeInitScript } from "@/lib/theme";
import { site } from "@/lib/site";
import "./globals.css";

// Root layout shared by the storefront and the admin dashboard: fonts, theme, and document shell.
// Each area adds its own chrome in its route group layout ((site) or admin).

// Fonts are downloaded at build time and self-hosted (no requests to Google at runtime)
const cormorant = Cormorant_Garamond({
  variable: "--font-cormorant",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  style: ["normal", "italic"],
  display: "swap",
});

const dmSans = DM_Sans({
  variable: "--font-dm-sans",
  subsets: ["latin"],
  display: "swap",
});

const tiroDevanagari = Tiro_Devanagari_Marathi({
  variable: "--font-tiro-devanagari",
  subsets: ["devanagari", "latin"],
  weight: "400",
  display: "swap",
});

export const metadata: Metadata = {
  // Makes relative image and page URLs absolute in link previews and the sitemap
  metadataBase: new URL(site.url),
  title: {
    default: "Avishkar Creations · Handmade Jewellery",
    template: "%s · Avishkar Creations",
  },
  description: site.description,
  // Link previews on WhatsApp, Instagram, Facebook, and X
  openGraph: {
    type: "website",
    siteName: site.name,
    locale: "en_IN",
    images: [{ url: "/og-image.jpg", width: 1200, height: 630, alt: `${site.name} logo` }],
  },
  twitter: { card: "summary_large_image" },
  // Installable app (Add to Home Screen); the admin layout points to its own manifest
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Avishkar", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#1f4d3a" },
    { media: "(prefers-color-scheme: dark)", color: "#121814" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // suppressHydrationWarning: the inline script sets data-theme before React hydrates
    <html
      lang="en"
      suppressHydrationWarning
      className={`${cormorant.variable} ${dmSans.variable} ${tiroDevanagari.variable} h-full antialiased`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body className="flex min-h-full flex-col bg-surface font-sans text-fg">{children}</body>
    </html>
  );
}
