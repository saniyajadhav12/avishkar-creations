import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Admin",
  // Admin pages are private: keep them out of search engines
  robots: { index: false, follow: false },
  // Installs as its own home-screen app (gold आ icon), separate from the storefront
  manifest: "/admin.webmanifest",
  appleWebApp: { capable: true, title: "Avishkar Admin", statusBarStyle: "default" },
};

export default function AdminLayout({ children }: { children: ReactNode }) {
  return <div className="flex min-h-full flex-1 flex-col">{children}</div>;
}
