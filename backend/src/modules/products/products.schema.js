import { z } from "zod";
import { paginationSchema } from "../../utils/pagination.js";

export const searchProductsQuery = paginationSchema.extend({
  q: z.string().trim().max(100).optional().transform((v) => v || undefined),
  categoryId: z.coerce.number().int().positive().optional(),
  shopId: z.coerce.number().int().positive().optional(),
  minPrice: z.coerce.number().int().min(0).optional(),
  maxPrice: z.coerce.number().int().min(0).optional(),
  minRating: z.coerce.number().min(0).max(5).optional(),
  inStock: z.enum(["1", "true", "0", "false"]).optional().transform((v) => v === "1" || v === "true"),
  sort: z.enum(["popular", "bestSelling", "newest", "priceAsc", "priceDesc", "ratingDesc"]).default("popular"),
});

export const productIdParams = z.object({
  id: z.coerce.number().int().positive(),
});

export const listReviewsQuery = paginationSchema.extend({
  rating: z.coerce.number().int().min(1).max(5).optional(),
});

export const createReviewBody = z.object({
  rating: z.coerce.number().int("Số sao phải là số nguyên từ 1 đến 5").min(1, "Tối thiểu 1 sao").max(5, "Tối đa 5 sao"),
  comment: z.string().trim().min(5, "Nội dung đánh giá tối thiểu 5 ký tự").max(2000, "Tối đa 2.000 ký tự"),
  images: z.array(z.string().trim().url("Link ảnh không hợp lệ").max(500)).max(5, "Tối đa 5 ảnh").default([]),
  orderId: z.coerce.number().int().positive().optional(),
});
