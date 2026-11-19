import "server-only";

import { BRAND_LOGOS } from "@/lib/brand";
import { env } from "@/lib/env";
import { getSetting } from "@/lib/services/settings";

/** Store identity used by every email (header, footer, contact help, reply-to). */
export type EmailBrand = {
  storeName: string;
  legalName: string;
  supportEmail: string;
  siteUrl: string;
  socialLinks: Array<{ label: string; href: string }>;
  logo: { url: string; width: number; height: number } | null;
};

const SOCIAL_LABEL: Record<string, string> = {
  instagram: "Instagram",
  tiktok: "TikTok",
  x: "X",
  youtube: "YouTube",
  facebook: "Facebook",
  pinterest: "Pinterest",
};

/** Absolute storefront URL for links in emails. */
export function siteUrl(path: string) {
  return new URL(path, env.NEXT_PUBLIC_SITE_URL).toString();
}

export async function getEmailBrand(): Promise<EmailBrand> {
  const store = await getSetting("store");
  return {
    // STORE_NAME (deployment config) wins over the Settings value when set.
    storeName: env.STORE_NAME ?? store.name,
    logo: BRAND_LOGOS.email
      ? {
          url: siteUrl(BRAND_LOGOS.email.src),
          width: BRAND_LOGOS.email.width,
          height: BRAND_LOGOS.email.height,
        }
      : null,
    legalName: store.legalName,
    supportEmail: store.supportEmail,
    siteUrl: siteUrl("/"),
    socialLinks: store.socialLinks.map((link) => ({
      label: SOCIAL_LABEL[link.platform] ?? link.platform,
      href: link.url,
    })),
  };
}

/** Private inbox for store notifications: ADMIN_NOTIFICATION_EMAIL, else Settings → Store. */
export async function getAdminNotificationEmail(): Promise<string | null> {
  if (env.ADMIN_NOTIFICATION_EMAIL) return env.ADMIN_NOTIFICATION_EMAIL;
  const store = await getSetting("store");
  return store.notificationEmail;
}
