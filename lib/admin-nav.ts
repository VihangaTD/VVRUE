import {
  BadgePercent,
  BarChart3,
  Boxes,
  FileText,
  Images,
  LayoutDashboard,
  Mail,
  MailCheck,
  Package,
  Receipt,
  ScrollText,
  Settings,
  Shapes,
  Star,
  Users,
  type LucideIcon,
} from "lucide-react";

export type AdminNavItem = {
  title: string;
  href: string;
  icon: LucideIcon;
  /** False while the section's management screens are still to be built. */
  ready: boolean;
  /** Extra words the command palette matches on. */
  keywords?: string;
};

export type AdminNavGroup = { label: string; items: readonly AdminNavItem[] };

export const adminNavGroups: readonly AdminNavGroup[] = [
  {
    label: "Overview",
    items: [
      {
        title: "Dashboard",
        href: "/admin/dashboard",
        icon: LayoutDashboard,
        ready: true,
        keywords: "home kpi sales",
      },
    ],
  },
  {
    label: "Store",
    items: [
      {
        title: "Orders",
        href: "/admin/orders",
        icon: Receipt,
        ready: true,
        keywords: "fulfilment refunds",
      },
      {
        title: "Products",
        href: "/admin/products",
        icon: Package,
        ready: true,
        keywords: "catalog images gallery",
      },
      { title: "Collections", href: "/admin/collections", icon: Shapes, ready: true },
      {
        title: "Inventory",
        href: "/admin/inventory",
        icon: Boxes,
        ready: true,
        keywords: "stock",
      },
      {
        title: "Discounts",
        href: "/admin/discounts",
        icon: BadgePercent,
        ready: true,
        keywords: "codes promotions sale",
      },
      {
        title: "Reviews",
        href: "/admin/reviews",
        icon: Star,
        ready: true,
        keywords: "moderation",
      },
    ],
  },
  {
    label: "Content",
    items: [
      {
        title: "Content",
        href: "/admin/content",
        icon: FileText,
        ready: true,
        keywords: "pages homepage banners",
      },
      {
        title: "Media Library",
        href: "/admin/media",
        icon: Images,
        ready: true,
        keywords: "cloudinary images video upload",
      },
    ],
  },
  {
    label: "Audience",
    items: [
      { title: "Customers", href: "/admin/customers", icon: Users, ready: false },
      {
        title: "Subscribers",
        href: "/admin/subscribers",
        icon: Mail,
        ready: true,
        keywords: "newsletter",
      },
      {
        title: "Analytics",
        href: "/admin/analytics",
        icon: BarChart3,
        ready: true,
        keywords: "reports",
      },
    ],
  },
  {
    label: "System",
    items: [
      {
        title: "Settings",
        href: "/admin/settings",
        icon: Settings,
        ready: true,
        keywords: "shipping tax payments",
      },
      {
        title: "Notifications",
        href: "/admin/notifications",
        icon: MailCheck,
        ready: true,
        keywords: "email resend contact retry failed",
      },
      {
        title: "Audit Logs",
        href: "/admin/audit-logs",
        icon: ScrollText,
        ready: true,
        keywords: "history security activity",
      },
    ],
  },
];

export const adminNav: readonly AdminNavItem[] = adminNavGroups.flatMap((group) => group.items);

/** Extra titles for pages that aren't sidebar items. */
const EXTRA_TITLES: Array<{ pattern: RegExp; title: string; parent?: string }> = [
  { pattern: /^\/admin\/account/, title: "Account & security" },
  { pattern: /^\/admin\/orders\/[^/]+$/, title: "Order", parent: "/admin/orders" },
  { pattern: /^\/admin\/products\/new$/, title: "New product", parent: "/admin/products" },
  { pattern: /^\/admin\/products\/[^/]+\/edit/, title: "Edit product", parent: "/admin/products" },
  { pattern: /^\/admin\/products\/[^/]+\/preview/, title: "Preview", parent: "/admin/products" },
  { pattern: /^\/admin\/content\/homepage$/, title: "Homepage", parent: "/admin/content" },
  {
    pattern: /^\/admin\/content\/announcements$/,
    title: "Announcement bar",
    parent: "/admin/content",
  },
  { pattern: /^\/admin\/content\/navigation$/, title: "Navigation", parent: "/admin/content" },
  { pattern: /^\/admin\/content\/footer$/, title: "Footer", parent: "/admin/content" },
  { pattern: /^\/admin\/content\/pages$/, title: "Pages", parent: "/admin/content" },
  { pattern: /^\/admin\/content\/pages\/[^/]+$/, title: "Edit page", parent: "/admin/content" },
  { pattern: /^\/admin\/discounts\/codes\/new$/, title: "New code", parent: "/admin/discounts" },
  { pattern: /^\/admin\/discounts\/codes\/[^/]+$/, title: "Edit code", parent: "/admin/discounts" },
  { pattern: /^\/admin\/discounts\/sales\/new$/, title: "New sale", parent: "/admin/discounts" },
  { pattern: /^\/admin\/discounts\/sales\/[^/]+$/, title: "Edit sale", parent: "/admin/discounts" },
];

/** Breadcrumb trail for a pathname, e.g. Products › Product images. */
export function adminBreadcrumbs(pathname: string): Array<{ title: string; href: string | null }> {
  const extra = EXTRA_TITLES.find((entry) => entry.pattern.test(pathname));
  if (extra) {
    const parent = extra.parent ? adminNav.find((item) => item.href === extra.parent) : undefined;
    return [
      ...(parent ? [{ title: parent.title, href: parent.href }] : []),
      { title: extra.title, href: null },
    ];
  }
  const item = [...adminNav]
    .sort((a, b) => b.href.length - a.href.length)
    .find((entry) => pathname === entry.href || pathname.startsWith(`${entry.href}/`));
  return item ? [{ title: item.title, href: null }] : [{ title: "Admin", href: null }];
}
