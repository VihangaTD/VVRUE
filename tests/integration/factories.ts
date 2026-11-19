import { prisma } from "@/lib/db/prisma";
import type { ProductStatus } from "@/lib/generated/prisma/enums";
import { createCart, setCartItemQuantity } from "@/lib/services/cart";
import { createOrderFromCart } from "@/lib/services/checkout";
import type { AddressInput } from "@/lib/validations/checkout";

let sequence = 0;
const next = () => (sequence += 1);

export async function createCategory() {
  const n = next();
  return prisma.productCategory.create({ data: { name: `Category ${n}`, slug: `category-${n}` } });
}

type ProductOptions = {
  basePrice?: number;
  compareAtPrice?: number | null;
  status?: ProductStatus;
  variants?: Array<{ size?: string; color?: string; stock?: number; price?: number | null }>;
};

/** Product with variants; opening stock is written through the ledger. */
export async function createProduct(options: ProductOptions = {}) {
  const n = next();
  const category = await createCategory();
  const product = await prisma.product.create({
    data: {
      name: `Test Tee ${n}`,
      slug: `test-tee-${n}`,
      shortDescription: "Test product",
      description: "Test product description",
      status: options.status ?? "PUBLISHED",
      publishedAt: new Date(),
      categoryId: category.id,
      basePrice: options.basePrice ?? 5000,
      compareAtPrice: options.compareAtPrice ?? null,
      variants: {
        create: (options.variants ?? [{}]).map((variant, index) => ({
          sku: `TEST-${n}-${index}`,
          size: variant.size ?? ["S", "M", "L", "XL"][index] ?? `S${index}`,
          color: variant.color ?? "Black",
          stock: variant.stock ?? 10,
          price: variant.price ?? null,
          position: index,
        })),
      },
    },
    include: { variants: { orderBy: { position: "asc" } } },
  });
  for (const variant of product.variants) {
    if (variant.stock > 0) {
      await prisma.inventoryAdjustment.create({
        data: {
          variantId: variant.id,
          delta: variant.stock,
          stockAfter: variant.stock,
          reason: "INITIAL_STOCK",
        },
      });
    }
  }
  return product;
}

export const testAddress: AddressInput = {
  firstName: "Test",
  lastName: "Shopper",
  line1: "1 Test Street",
  city: "Testville",
  region: "NY",
  postalCode: "10001",
  country: "US",
};

export async function cartWith(
  lines: Array<{ variantId: string; quantity: number }>,
  discountCode?: string,
) {
  const cart = await createCart();
  for (const line of lines) await setCartItemQuantity(cart.token, line);
  if (discountCode) await prisma.cart.update({ where: { id: cart.id }, data: { discountCode } });
  return cart;
}

export async function placeOrder(
  lines: Array<{ variantId: string; quantity: number }>,
  options: { email?: string; discountCode?: string; idempotencyKey?: string; now?: Date } = {},
) {
  const cart = await cartWith(lines, options.discountCode);
  return createOrderFromCart(
    {
      cartToken: cart.token,
      idempotencyKey: options.idempotencyKey ?? `test-key-${next()}-${Date.now()}`,
      email: options.email ?? "shopper@example.com",
      shippingAddress: testAddress,
      shippingMethodCode: "standard",
    },
    { now: options.now },
  );
}

export async function variantState(variantId: string) {
  return prisma.productVariant.findUniqueOrThrow({
    where: { id: variantId },
    select: { stock: true, reservedStock: true },
  });
}
