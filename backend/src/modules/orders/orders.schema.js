import { z } from "zod";
import { paginationSchema } from "../../utils/pagination.js";

const id = z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER);
export const orderParams = z.object({ id });
export const orderStatus = z.enum(["PENDING", "CONFIRMED", "SHIPPING", "DELIVERED", "CANCELLED"]);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((s) => {
  const d = new Date(`${s}T00:00:00Z`);
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === s;
}, "Ngày không hợp lệ (YYYY-MM-DD)");
const optional = (schema) => z.preprocess((v) => v === "" ? undefined : v, schema.optional());

export const orderFilters = paginationSchema.extend({
  status: optional(orderStatus),
  from: optional(day),
  to: optional(day),
}).refine((v) => !v.from || !v.to || v.from <= v.to, { message: "Ngày bắt đầu phải trước ngày kết thúc", path: ["to"] });

export const checkoutBody = z.object({
  requestId: z.string().uuid(),
  productIds: z.array(id).min(1).max(100).optional(),
  receiverName: z.string().trim().min(1).max(100),
  receiverPhone: z.string().trim().regex(/^\+?[0-9]{9,14}$/, "Số điện thoại không hợp lệ"),
  shippingAddress: z.string().trim().min(5).max(300),
  note: z.string().trim().max(500).default(""),
  paymentMethod: z.enum(["COD", "BANK", "EWALLET"]).default("COD"),
  vouchers: z.array(z.object({ shopId: id, code: z.string().trim().min(1).max(30) }).strict()).max(100).default([]),
}).strict().superRefine((v, ctx) => {
  if (v.productIds && new Set(v.productIds).size !== v.productIds.length)
    ctx.addIssue({ code: "custom", path: ["productIds"], message: "Sản phẩm không được trùng" });
  if (new Set(v.vouchers.map((x) => x.shopId)).size !== v.vouchers.length)
    ctx.addIssue({ code: "custom", path: ["vouchers"], message: "Mỗi shop chỉ dùng một voucher" });
});

export const voucherFilters = z.object({
  shopId: id.optional(),
  subtotal: z.coerce.number().int().min(0).max(99_999_999_999_999).optional(),
});
export const statusBody = z.object({ status: z.enum(["CONFIRMED", "SHIPPING", "DELIVERED"]) }).strict();
