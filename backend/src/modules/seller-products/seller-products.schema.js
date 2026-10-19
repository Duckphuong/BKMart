import { z } from "zod";
import { paginationSchema } from "../../utils/pagination.js";

// Tên khóa trong Mongo không được bắt đầu bằng "$" hoặc chứa "." (tránh NoSQL injection / lỗi lưu trữ)
const mongoKey = z.string().trim().min(1, "Tên thuộc tính không được để trống").max(50)
  .regex(/^[^$.][^.]*$/, "Tên thuộc tính không được bắt đầu bằng $ hoặc chứa dấu chấm");
const attrValue = z.union([z.string().trim().max(200), z.number(), z.boolean()]);

export const productBody = z.object({
  name: z.string().trim().min(5, "Tên sản phẩm tối thiểu 5 ký tự").max(200),
  categoryId: z.coerce.number({ invalid_type_error: "Hãy chọn danh mục" }).int().positive("Hãy chọn danh mục"),
  price: z.coerce.number().int("Giá phải là số nguyên (VND)").min(1000, "Giá tối thiểu 1.000 ₫").max(999_999_999),
  stock: z.coerce.number().int("Tồn kho phải là số nguyên").min(0, "Tồn kho không được âm").max(1_000_000),
  thumbnailUrl: z.string().trim().url("Link ảnh không hợp lệ").max(500).optional().or(z.literal("").transform(() => undefined)),
  description: z.string().max(20000).default(""),
  attributes: z.record(mongoKey, attrValue).default({})
    .refine((o) => Object.keys(o).length <= 30, "Tối đa 30 thuộc tính"),
  images: z.array(z.string().trim().url("Link ảnh không hợp lệ").max(500)).max(9, "Tối đa 9 ảnh").default([]),
  variants: z.array(z.object({
    sku: z.string().trim().max(60).optional().or(z.literal("").transform(() => undefined)),
    options: z.record(mongoKey, z.string().trim().min(1).max(50))
      .refine((o) => Object.keys(o).length >= 1, "Biến thể cần ít nhất 1 lựa chọn"),
    priceDelta: z.coerce.number().int().min(-100_000_000).max(100_000_000).default(0),
  })).max(50, "Tối đa 50 biến thể").default([]),
  tags: z.array(z.string().trim().min(1).max(40)).max(10, "Tối đa 10 tag").default([]),
});

export const listQuery = paginationSchema.extend({
  status: z.enum(["ACTIVE", "HIDDEN", "BANNED"]).optional(),
  categoryId: z.coerce.number().int().positive().optional(),
  q: z.string().trim().max(100).optional().transform((v) => v || undefined),
  lowStock: z.enum(["1", "true"]).optional().transform(Boolean),
  sort: z.enum(["newest", "updated", "bestSelling", "priceAsc", "priceDesc", "stockAsc"]).default("newest"),
});

export const idParams = z.object({ id: z.coerce.number().int().positive() });
export const statusBody = z.object({ status: z.enum(["ACTIVE", "HIDDEN"]) });
export const suggestionQuery = z.object({ categoryId: z.coerce.number().int().positive() });
