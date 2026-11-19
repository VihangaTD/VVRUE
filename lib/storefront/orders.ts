import "server-only";

import { prisma } from "@/lib/db/prisma";

/** True when this browser's cart started the order (it may cancel its checkout). */
export async function isOrderOwnedByCart(publicToken: string, cartToken: string | null) {
  if (!cartToken) return false;
  const order = await prisma.order.findUnique({
    where: { publicToken },
    select: { cart: { select: { token: true } } },
  });
  return order?.cart?.token === cartToken;
}
