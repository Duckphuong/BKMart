import { HttpError } from "../../utils/http-error.js";
import { paged, toOffset } from "../../utils/pagination.js";
import { requireActiveShop } from "../shops/shops.service.js";
import * as repo from "./stats.repository.js";

/** Mặc định 12 tháng gần nhất (tính cả tháng hiện tại). to là mốc LOẠI TRỪ. */
function range({ from, to, months = 12 }) {
  const now = new Date();
  const toDate = to ? new Date(to.getFullYear(), to.getMonth() + 1, 1) : new Date(now.getFullYear(), now.getMonth() + 1, 1);
  const fromDate = from ? new Date(from.getFullYear(), from.getMonth(), 1) : new Date(toDate.getFullYear(), toDate.getMonth() - months, 1);
  if (fromDate >= toDate) throw HttpError.badRequest("Khoảng thời gian không hợp lệ", [{ field: "from", message: "Từ tháng phải trước Đến tháng" }]);
  return { from: fromDate, to: toDate };
}

/** Điền các tháng không có đơn bằng 0 để biểu đồ không bị "nhảy cóc" */
function fillMonths(rows, { from, to }) {
  const byMonth = new Map(rows.map((r) => [r.month, r]));
  const out = [];
  for (let d = new Date(from); d < to; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) {
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    out.push(byMonth.get(key) || { month: key, orderCount: 0, revenue: 0, deliveredRevenue: 0 });
  }
  return out;
}

const statusMap = (rows) => Object.fromEntries(rows.map((r) => [r.status, r.cnt]));

async function revenue(shopId, q) {
  const r = range(q);
  const items = fillMonths(await repo.revenueByMonth({ shopId, ...r }), r);
  const total = items.reduce((s, m) => s + m.revenue, 0);
  const orderCount = items.reduce((s, m) => s + m.orderCount, 0);
  return { from: r.from, to: r.to, items, totalRevenue: total, totalOrders: orderCount };
}

async function topProducts(shopId, { limit }) {
  const rows = await repo.topProductsAboveAverage({ shopId, limit });
  return { avgQty: rows[0]?.avgQty ?? 0, items: rows.map(({ avgQty, ...r }) => r) };
}

// ---------------- Admin ----------------
export async function adminSummary() {
  const [summary, byStatus] = await Promise.all([repo.adminSummary(), repo.ordersByStatus(null)]);
  return { ...summary, ordersByStatus: statusMap(byStatus) };
}
export const adminRevenue = (q) => revenue(null, q);
export const adminTopProducts = (q) => topProducts(null, q);
export async function adminTopShops(q) {
  return { items: await repo.topShops({ ...range(q), limit: q.limit }) };
}
export async function adminInactiveBuyers({ page, pageSize }) {
  const rows = await repo.inactiveBuyers(toOffset({ page, pageSize }));
  return paged(rows.map(({ totalCount, ...r }) => r), rows[0]?.totalCount ?? 0, { page, pageSize });
}

// ---------------- Seller ----------------
export async function shopSummary(user) {
  const shop = await requireActiveShop(user.shopId);
  const [summary, byStatus, lowStock] = await Promise.all([
    repo.shopSummary(shop.shopId), repo.ordersByStatus(shop.shopId), repo.lowStockProducts(shop.shopId),
  ]);
  return { shopName: shop.name, ...summary, lowStockThreshold: repo.LOW_STOCK, ordersByStatus: statusMap(byStatus), lowStock };
}
export async function shopRevenue(user, q) {
  const shop = await requireActiveShop(user.shopId);
  return revenue(shop.shopId, q);
}
export async function shopTopProducts(user, q) {
  const shop = await requireActiveShop(user.shopId);
  return topProducts(shop.shopId, q);
}
