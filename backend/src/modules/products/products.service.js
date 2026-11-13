// F3 & F4 (TV2) — Tầng nghiệp vụ cho tìm kiếm, chi tiết sản phẩm và đánh giá.
import { HttpError } from "../../utils/http-error.js";
import { paged, toOffset } from "../../utils/pagination.js";
import * as categoryRepo from "../categories/categories.repository.js";
import { logActivity } from "../activity/activity.repository.js";
import * as repo from "./products.repository.js";

const toItem = ({ totalCount, ...r }) => r;

export async function search(filters, user) {
  let mongoProductIds = [];
  if (filters.q) {
    mongoProductIds = await repo.searchDetailIdsByKeyword(filters.q).catch(() => []);
  }
  const rows = await repo.searchProducts({
    ...filters,
    mongoProductIds,
    ...toOffset(filters),
  });
  if (filters.q) {
    logActivity(user?.id ?? null, "SEARCH", { keyword: filters.q, results: rows[0]?.totalCount ?? 0 });
  }
  return paged(rows.map(toItem), rows[0]?.totalCount ?? 0, filters);
}

export async function checkReviewEligibility(userId, productId) {
  if (!userId) return { canReview: false, eligibleOrderIds: [], reason: "UNAUTHENTICATED" };
  const deliveredOrderIds = await repo.findDeliveredOrderIds(userId, productId);
  if (deliveredOrderIds.length === 0) {
    return { canReview: false, eligibleOrderIds: [], reason: "NO_DELIVERED_ORDER" };
  }
  const reviewedOrderIds = new Set(await repo.findReviewedOrderIds(userId, productId, deliveredOrderIds));
  const eligibleOrderIds = deliveredOrderIds.filter((id) => !reviewedOrderIds.has(id));
  if (eligibleOrderIds.length === 0) {
    return { canReview: false, eligibleOrderIds: [], reason: "ALREADY_REVIEWED" };
  }
  return { canReview: true, eligibleOrderIds, reason: null };
}

export async function getOne(productId, user) {
  const row = await repo.findPublicById(productId);
  if (!row) throw HttpError.notFound("Không tìm thấy sản phẩm hoặc sản phẩm đã ngừng bán");

  const [details, ancestors, reviewStats, eligibility] = await Promise.all([
    repo.findProductDetails(productId),
    categoryRepo.findAncestors(row.categoryId),
    repo.aggregateReviewStats(productId),
    checkReviewEligibility(user?.id, productId),
  ]);

  if (user?.id) {
    logActivity(user.id, "VIEW_PRODUCT", { productId });
  }

  return {
    productId: row.productId,
    name: row.name,
    price: row.price,
    salePrice: row.salePrice ?? null,
    flashSale: row.flashSaleId
      ? {
          flashSaleId: row.flashSaleId,
          salePrice: row.salePrice,
          quantity: row.flashQuantity,
          sold: row.flashSold,
          endAt: row.flashEndAt,
        }
      : null,
    stock: row.stock,
    soldCount: row.soldCount,
    ratingAvg: reviewStats.ratingCount > 0 ? reviewStats.ratingAvg : row.ratingAvg,
    ratingCount: reviewStats.ratingCount > 0 ? reviewStats.ratingCount : row.ratingCount,
    thumbnailUrl: row.thumbnailUrl,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    category: {
      id: row.categoryId,
      name: row.categoryName,
      slug: row.categorySlug,
    },
    breadcrumb: ancestors.map((a) => ({ id: a.categoryId, name: a.name, slug: a.slug })),
    shop: {
      id: row.shopId,
      name: row.shopName,
      description: row.shopDescription,
      address: row.shopAddress,
      productCount: row.shopProductCount,
      createdAt: row.shopCreatedAt,
    },
    details: details ?? {
      productId,
      shopId: row.shopId,
      description: "",
      attributes: {},
      images: row.thumbnailUrl ? [row.thumbnailUrl] : [],
      variants: [],
      tags: [],
    },
    reviewSummary: reviewStats,
    reviewEligibility: eligibility,
  };
}

export async function listReviews(productId, filters) {
  const product = await repo.findPublicById(productId);
  if (!product) throw HttpError.notFound("Không tìm thấy sản phẩm");

  const [{ items, total }, summary] = await Promise.all([
    repo.findReviews({ productId, rating: filters.rating, ...toOffset(filters) }),
    repo.aggregateReviewStats(productId),
  ]);

  return {
    ...paged(items, total, filters),
    summary,
  };
}

export async function createReview(user, productId, input) {
  const product = await repo.findPublicById(productId);
  if (!product) throw HttpError.notFound("Không tìm thấy sản phẩm");

  const deliveredOrderIds = await repo.findDeliveredOrderIds(user.id, productId);
  if (deliveredOrderIds.length === 0) {
    throw HttpError.forbidden("Chỉ người mua đã nhận hàng (đơn DELIVERED) mới được đánh giá sản phẩm này");
  }

  const reviewedSet = new Set(await repo.findReviewedOrderIds(user.id, productId, deliveredOrderIds));
  const eligibleOrderIds = deliveredOrderIds.filter((id) => !reviewedSet.has(id));

  if (eligibleOrderIds.length === 0) {
    throw HttpError.conflict("Bạn đã đánh giá sản phẩm này cho tất cả đơn hàng đã nhận");
  }

  let targetOrderId = eligibleOrderIds[0];
  if (input.orderId !== undefined) {
    if (!deliveredOrderIds.includes(input.orderId)) {
      throw HttpError.forbidden("Đơn hàng này không thuộc về bạn hoặc chưa ở trạng thái DELIVERED");
    }
    if (reviewedSet.has(input.orderId)) {
      throw HttpError.conflict("Đơn hàng này đã được đánh giá trước đó");
    }
    targetOrderId = input.orderId;
  }

  const reviewDoc = {
    productId,
    orderId: targetOrderId,
    userId: user.id,
    userName: user.fullName || user.email,
    rating: input.rating,
    comment: input.comment,
    images: input.images ?? [],
    createdAt: new Date(),
  };

  await repo.insertReview(reviewDoc);
  try {
    const stats = await repo.aggregateReviewStats(productId);
    await repo.updateProductRatingCache(productId, stats);
    logActivity(user.id, "CREATE_REVIEW", { productId, orderId: targetOrderId, rating: input.rating });
    const { _id, ...cleanDoc } = reviewDoc;
    return { review: cleanDoc, summary: stats };
  } catch (err) {
    await repo.deleteReviewByOrder(targetOrderId, productId).catch(() => {});
    throw err;
  }
}
