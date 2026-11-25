import { z } from "zod";
import { paginationSchema } from "../../utils/pagination.js";

// ?from=2026-01&to=2026-10 (theo tháng, tính cả 2 đầu) hoặc ?months=6
const month = z.string().regex(/^\d{4}-\d{2}$/, "Định dạng YYYY-MM").transform((v) => new Date(`${v}-01T00:00:00`)).optional();

export const rangeQuery = z.object({
  from: month,
  to: month,
  months: z.coerce.number().int().min(1).max(36).default(12),
});

export const topQuery = rangeQuery.extend({
  limit: z.coerce.number().int().min(1).max(50).default(10),
});

export const inactiveBuyersQuery = paginationSchema;
