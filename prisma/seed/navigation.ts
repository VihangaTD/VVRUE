import type { DbClient } from "../../lib/db/types";
import type { NavigationMenu } from "../../lib/generated/prisma/enums";
import type { DemoNavItem } from "./content";

/**
 * Replaces the listed menus with the given tree (parents first, then
 * children). Menus not present in `menus` are left untouched.
 */
export async function syncNavigation(
  db: DbClient,
  menus: Partial<Record<NavigationMenu, DemoNavItem[]>>,
) {
  for (const [menu, items] of Object.entries(menus) as Array<[NavigationMenu, DemoNavItem[]]>) {
    // Children cascade-delete with their parent.
    await db.navigationItem.deleteMany({ where: { menu } });
    for (const [position, item] of items.entries()) {
      const parent = await db.navigationItem.create({
        data: { menu, label: item.label, href: item.href, position },
      });
      if (item.children?.length) {
        await db.navigationItem.createMany({
          data: item.children.map((child, childPosition) => ({
            menu,
            label: child.label,
            href: child.href,
            parentId: parent.id,
            position: childPosition,
          })),
        });
      }
    }
  }
}
