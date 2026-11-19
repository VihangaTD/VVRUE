import type { Metadata } from "next";
import { BRAND } from "@/lib/brand";

export const metadata: Metadata = {
  title: { default: "Admin", template: `%s · ${BRAND.name} Admin` },
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

/** Shared by the public login page and the protected admin panel. */
export default function AdminRootLayout({ children }: { children: React.ReactNode }) {
  return children;
}
