import { z } from "zod";

// Dùng chung cho mọi API danh sách: ?page=1&pageSize=20
export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

/** Bind cho Oracle: ... OFFSET :offset ROWS FETCH NEXT :limit ROWS ONLY */
export const toOffset = ({ page, pageSize }) => ({ offset: (page - 1) * pageSize, limit: pageSize });

/** Định dạng trả về thống nhất cho danh sách */
export const paged = (items, total, { page, pageSize }) => ({
  items, total, page, pageSize, totalPages: Math.ceil(total / pageSize),
});
