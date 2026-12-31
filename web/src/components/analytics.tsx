import Script from "next/script";

/**
 * Cloudflare Web Analytics (cookie-free, no personal data), storefront only.
 * The token is set in Cloudflare Pages for Production only, so local dev, CI, and preview
 * deployments never count as visits. spa: true also counts in-app navigation between pages.
 */
const token = process.env.NEXT_PUBLIC_CF_ANALYTICS_TOKEN;

export function Analytics() {
  if (!token) return null;

  return (
    <Script
      src="https://static.cloudflareinsights.com/beacon.min.js"
      strategy="afterInteractive"
      data-cf-beacon={JSON.stringify({ token, spa: true })}
    />
  );
}
