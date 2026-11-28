// F3 & F4 (TV2) — Tìm kiếm, lọc sản phẩm, xem chi tiết & đánh giá sản phẩm.
// Sử dụng kết hợp các index đã thiết kế ở Topic 02:
//  - Oracle: ix_products_cat_status_sold (ESR), ix_products_status_price, ix_products_status_created,
//            ix_products_upper_name (Function-based), ix_orders_buyer_status
//  - MongoDB: ix_details_text (Text index), ix_reviews_prod_rating_date (ESR compound)
import { query, queryOne } from "../../db/oracle.js";
import { col } from "../../db/mongo.js";

const SORTS = {
  popular: "p.sold_count DESC, p.product_id DESC",
  bestSelling: "p.sold_count DESC, p.product_id DESC",
  newest: "p.created_at DESC, p.product_id DESC",
  priceAsc: "p.price ASC, p.product_id ASC",
  priceDesc: "p.price DESC, p.product_id DESC",
  ratingDesc: "p.rating_avg DESC, p.rating_count DESC, p.product_id DESC",
};

/**
 * Tìm productId trong MongoDB product_details khớp từ khóa qua Text Index (tags, brand, description).
 */
export async function searchDetailIdsByKeyword(q) {
  if (!q) return [];
  const docs = await col("product_details")
    .find(
      { $text: { $search: q } },
      { projection: { _id: 0, productId: 1, score: { $meta: "textScore" } } }
    )
    .sort({ score: { $meta: "textScore" } })
    .limit(100)
    .toArray();
  return docs.map((d) => d.productId);
}

/**
 * F3: Tìm kiếm và lọc sản phẩm kết hợp nhiều điều kiện (loại query d, e, f).
 * - Chỉ trả sản phẩm ACTIVE của shop ACTIVE.
 * - Nếu chọn danh mục cha, tự động lấy sản phẩm của mọi danh mục con qua CONNECT BY.
 * - Kết hợp từ khóa trên UPPER(p.name) (Function-Based Index) và danh sách ID từ Mongo Text Index.
 */
export function searchProducts({
  q,
  mongoProductIds = [],
  categoryId,
  shopId,
  minPrice,
  maxPrice,
  minRating,
  inStock,
  sort,
  offset,
  limit,
}) {
  const binds = {
    q: q ?? null,
    categoryId: categoryId ?? null,
    shopId: shopId ?? null,
    minPrice: minPrice ?? null,
    maxPrice: maxPrice ?? null,
    minRating: minRating ?? null,
    inStock: inStock ? 1 : 0,
    offset,
    limit,
  };

  // Từ khóa khớp tên sản phẩm HOẶC tên shop (ô tìm kiếm ghi "Tìm sản phẩm, thương hiệu, shop...")
  const nameOrShop = "(UPPER(p.name) LIKE '%' || UPPER(:q) || '%' OR UPPER(s.name) LIKE '%' || UPPER(:q) || '%')";
  let keywordClause = `(:q IS NULL OR ${nameOrShop})`;
  if (q && mongoProductIds.length > 0) {
    const idPlaceholders = mongoProductIds.map((id, idx) => {
      const key = `mid${idx}`;
      binds[key] = id;
      return `:${key}`;
    });
    keywordClause = `(${nameOrShop} OR p.product_id IN (${idPlaceholders.join(", ")}))`;
  }

  const orderBy = SORTS[sort] ?? SORTS.popular;

  return query(
    `SELECT p.product_id, p.shop_id, p.category_id, p.name, p.price, p.stock,
            p.sold_count, p.rating_avg, p.rating_count, p.thumbnail_url, p.created_at,
            s.name AS shop_name, s.address AS shop_address,
            c.name AS category_name, c.slug AS category_slug,
            (SELECT MIN(f.sale_price)
               FROM flash_sales f
              WHERE f.product_id = p.product_id
                AND SYSTIMESTAMP BETWEEN f.start_at AND f.end_at
                AND f.sold < f.quantity) AS sale_price,
            COUNT(*) OVER () AS total_count
     FROM products p
     JOIN shops s      ON s.shop_id = p.shop_id
     JOIN categories c ON c.category_id = p.category_id
     WHERE p.status = 'ACTIVE'
       AND s.status = 'ACTIVE'
       AND ${keywordClause}
       AND (:categoryId IS NULL OR p.category_id IN (
             SELECT category_id FROM categories
             START WITH category_id = :categoryId
             CONNECT BY PRIOR category_id = parent_id
           ))
       AND (:shopId    IS NULL OR p.shop_id    = :shopId)
       AND (:minPrice  IS NULL OR p.price     >= :minPrice)
       AND (:maxPrice  IS NULL OR p.price     <= :maxPrice)
       AND (:minRating IS NULL OR p.rating_avg >= :minRating)
       AND (:inStock = 0       OR p.stock      > 0)
     ORDER BY ${orderBy}
     OFFSET :offset ROWS FETCH NEXT :limit ROWS ONLY`,
    binds
  );
}

/**
 * F4: Lấy thông tin sản phẩm đang bán kèm thông tin shop, danh mục và chương trình flash sale (JOIN).
 */
export function findPublicById(productId) {
  return queryOne(
    `SELECT p.product_id, p.shop_id, p.category_id, p.name, p.price, p.stock,
            p.sold_count, p.rating_avg, p.rating_count, p.thumbnail_url, p.status,
            p.created_at, p.updated_at,
            s.name AS shop_name, s.description AS shop_description,
            s.address AS shop_address, s.created_at AS shop_created_at,
            (SELECT COUNT(*) FROM products sp WHERE sp.shop_id = s.shop_id AND sp.status = 'ACTIVE') AS shop_product_count,
            c.name AS category_name, c.slug AS category_slug,
            f.flash_sale_id, f.sale_price, f.quantity AS flash_quantity,
            f.sold AS flash_sold, f.end_at AS flash_end_at
     FROM products p
     JOIN shops s      ON s.shop_id = p.shop_id
     JOIN categories c ON c.category_id = p.category_id
     LEFT JOIN flash_sales f
            ON f.product_id = p.product_id
           AND SYSTIMESTAMP BETWEEN f.start_at AND f.end_at
           AND f.sold < f.quantity
     WHERE p.product_id = :productId
       AND p.status = 'ACTIVE'
       AND s.status = 'ACTIVE'
     FETCH FIRST 1 ROWS ONLY`,
    { productId }
  );
}

/**
 * F4: Lấy chi tiết mô tả, thuộc tính linh hoạt, biến thể từ MongoDB product_details.
 */
export function findProductDetails(productId) {
  return col("product_details").findOne({ productId }, { projection: { _id: 0 } });
}

/**
 * F4: Thống kê phân bố 1..5 sao và điểm trung bình từ MongoDB reviews bằng $group (loại query h - Aggregate).
 */
export async function aggregateReviewStats(productId) {
  const rows = await col("reviews")
    .aggregate([
      { $match: { productId } },
      { $group: { _id: "$rating", count: { $sum: 1 } } },
    ])
    .toArray();

  const distribution = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  let totalCount = 0;
  let weightedSum = 0;
  for (const r of rows) {
    if (r._id >= 1 && r._id <= 5) {
      distribution[r._id] = r.count;
      totalCount += r.count;
      weightedSum += r._id * r.count;
    }
  }
  const ratingAvg = totalCount > 0 ? Math.round((weightedSum / totalCount) * 10) / 10 : 0;
  return { ratingAvg, ratingCount: totalCount, distribution };
}

/**
 * F4: Danh sách đánh giá của sản phẩm (dùng compound ESR index ix_reviews_prod_rating_date).
 */
export async function findReviews({ productId, rating, offset, limit }) {
  const filter = { productId, ...(rating ? { rating } : {}) };
  const [items, total] = await Promise.all([
    col("reviews")
      .find(filter, { projection: { _id: 0 } })
      .sort({ createdAt: -1 })
      .skip(offset)
      .limit(limit)
      .toArray(),
    col("reviews").countDocuments(filter),
  ]);
  return { items, total };
}

/**
 * F4: Tìm các đơn hàng DELIVERED của người mua có chứa sản phẩm này (JOIN ORDERS + ORDER_ITEMS).
 */
export async function findDeliveredOrderIds(userId, productId) {
  const rows = await query(
    `SELECT o.order_id
     FROM orders o
     JOIN order_items oi ON oi.order_id = o.order_id
     WHERE o.buyer_id = :userId
       AND o.status = 'DELIVERED'
       AND oi.product_id = :productId
     ORDER BY o.created_at DESC`,
    { userId, productId }
  );
  return rows.map((r) => r.orderId);
}

/**
 * F4: Tìm các orderId mà người dùng đã viết đánh giá cho sản phẩm này trong MongoDB.
 */
export async function findReviewedOrderIds(userId, productId, orderIds) {
  if (!orderIds.length) return [];
  const docs = await col("reviews")
    .find(
      { userId, productId, orderId: { $in: orderIds } },
      { projection: { _id: 0, orderId: 1 } }
    )
    .toArray();
  return docs.map((d) => d.orderId);
}

export function insertReview(doc) {
  return col("reviews").insertOne(doc);
}

export function deleteReviewByOrder(orderId, productId) {
  return col("reviews").deleteOne({ orderId, productId });
}

export function updateProductRatingCache(productId, { ratingAvg, ratingCount }) {
  return query(
    `UPDATE products
     SET rating_avg = :ratingAvg, rating_count = :ratingCount
     WHERE product_id = :productId`,
    { productId, ratingAvg, ratingCount },
    { raw: true }
  );
}
