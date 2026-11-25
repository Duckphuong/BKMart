import { col } from "../../db/mongo.js";

const MAX_TIME_MS = 5_000;

// Remove only the purchased revision; later cart edits/re-adds must survive.
// Legacy items have no UUID, so match all existing mutable fields instead.
export function cleanupItemFilter(item) {
  if (item.revision) return { productId: item.productId, revision: item.revision };
  return {
    productId: item.productId,
    revision: { $exists: false },
    quantity: item.quantity,
    selected: item.selected === undefined ? { $exists: false } : item.selected,
    addedAt: item.addedAt ? new Date(item.addedAt) : { $exists: false },
  };
}

export const findCartSnapshot = (userId) => col("carts").findOne(
  { userId }, { projection: { _id: 0, userId: 1, items: 1 }, maxTimeMS: MAX_TIME_MS },
);

export async function removePurchasedItems(userId, items) {
  if (!items.length) return;
  await col("carts").updateOne(
    { userId },
    { $pull: { items: { $or: items.map(cleanupItemFilter) } }, $set: { updatedAt: new Date() } },
    { writeConcern: { w: "majority", wtimeoutMS: MAX_TIME_MS }, maxTimeMS: MAX_TIME_MS },
  );
}
