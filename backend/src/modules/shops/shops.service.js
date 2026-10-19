import { withTransaction } from "../../db/oracle.js";
import { HttpError } from "../../utils/http-error.js";
import { paged, toOffset } from "../../utils/pagination.js";
import { issueSession } from "../auth/auth.service.js";
import { logActivity } from "../activity/activity.repository.js";
import * as repo from "./shops.repository.js";

/**
 * F2 — Mở shop: tạo SHOPS + đổi role BUYER -> SELLER trong CÙNG 1 transaction.
 * Nếu bước 2 thất bại (vd tài khoản bị khóa giữa chừng) thì shop vừa tạo cũng bị ROLLBACK.
 * Trả về token mới vì role và shopId trong JWT đã thay đổi.
 */
export async function openShop(userId, { name, description, address }) {
  if (await repo.findByName(name)) throw HttpError.conflict("Tên shop đã được sử dụng");
  const shopId = await withTransaction(async (conn) => {
    const id = await repo.insertShop(conn, { ownerId: userId, name, description, address });
    if ((await repo.promoteToSeller(conn, userId)) === 0)
      throw HttpError.conflict("Chỉ tài khoản người mua đang hoạt động mới mở được shop");
    return id;
  });
  logActivity(userId, "OPEN_SHOP", { shopId });
  return issueSession(userId);
}

/** Dùng chung cho các module của người bán: shop phải tồn tại và đang hoạt động */
export async function requireActiveShop(shopId) {
  const shop = shopId ? await repo.findById(shopId) : null;
  if (!shop) throw HttpError.forbidden("Tài khoản chưa có shop");
  if (shop.status !== "ACTIVE") throw HttpError.forbidden("Shop đang bị khóa, không thể thực hiện thao tác này");
  return shop;
}

// ---------------- Admin ----------------
export async function listShops({ status, q, sort, page, pageSize }) {
  const [rows, counts] = await Promise.all([
    repo.searchShops({ status, q, sort, ...toOffset({ page, pageSize }) }),
    repo.countByStatus(),
  ]);
  const total = rows[0]?.totalCount ?? 0;
  const items = rows.map(({ totalCount, ...r }) => r);
  return {
    ...paged(items, total, { page, pageSize }),
    statusCounts: Object.fromEntries(counts.map((c) => [c.status, c.cnt])),
  };
}

export async function setShopStatus(adminId, shopId, status) {
  if ((await repo.updateStatus(shopId, status)) === 0) throw HttpError.notFound("Không tìm thấy shop");
  logActivity(adminId, status === "LOCKED" ? "LOCK_SHOP" : "UNLOCK_SHOP", { shopId });
  return repo.findById(shopId);
}
