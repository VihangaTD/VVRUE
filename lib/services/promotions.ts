import "server-only";

import { prisma } from "@/lib/db/prisma";
import type { DbClient } from "@/lib/db/types";
import type { Prisma } from "@/lib/generated/prisma/client";
import type { CampaignRule } from "@/lib/pricing";

/** Prisma filter for campaigns running at `now`. */
export function activeCampaignWhere(now: Date): Prisma.PromotionCampaignWhereInput {
  return {
    isActive: true,
    startsAt: { lte: now },
    OR: [{ endsAt: null }, { endsAt: { gt: now } }],
  };
}

/** Relation include that loads a product's currently active campaign rules. */
export function activePromotionsInclude(now: Date) {
  return {
    where: { campaign: activeCampaignWhere(now) },
    select: {
      overridePrice: true,
      campaign: { select: { id: true, type: true, value: true, priority: true } },
    },
  } satisfies Prisma.Product$promotionsArgs;
}

type PromotionRow = {
  overridePrice: number | null;
  campaign: { id: string; type: CampaignRule["type"]; value: number; priority: number };
};

export function toCampaignRules(rows: readonly PromotionRow[]): CampaignRule[] {
  return rows.map((row) => ({
    campaignId: row.campaign.id,
    type: row.campaign.type,
    value: row.campaign.value,
    priority: row.campaign.priority,
    overridePrice: row.overridePrice,
  }));
}

export async function listActiveCampaigns(now = new Date(), db: DbClient = prisma) {
  return db.promotionCampaign.findMany({
    where: activeCampaignWhere(now),
    orderBy: [{ priority: "desc" }, { startsAt: "desc" }],
    include: { _count: { select: { products: true } } },
  });
}

export async function getCampaignBySlug(slug: string, db: DbClient = prisma) {
  return db.promotionCampaign.findUnique({
    where: { slug },
    include: { products: { select: { productId: true, overridePrice: true } } },
  });
}
