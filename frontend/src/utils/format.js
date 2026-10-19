// Định dạng hiển thị dùng chung
const vnd = new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND", maximumFractionDigits: 0 });
const num = new Intl.NumberFormat("vi-VN");

/** 1250000 -> "1.250.000 ₫" */
export const formatVND = (n) => vnd.format(Number(n) || 0);

/** 12500 -> "12.500"; compact: 12500 -> "12,5k" (kiểu "Đã bán 12,5k") */
export function formatNumber(n, { compact = false } = {}) {
  n = Number(n) || 0;
  if (compact && n >= 1000) return `${num.format(Math.round(n / 100) / 10)}k`;
  return num.format(n);
}

/** "2026-10-19T05:42:51.000Z" -> "19/10/2026 12:42" (theo giờ máy người dùng) */
export function formatDate(value, { time = true } = {}) {
  if (!value) return "";
  const d = new Date(value);
  const p = (n) => String(n).padStart(2, "0");
  const date = `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()}`;
  return time ? `${date} ${p(d.getHours())}:${p(d.getMinutes())}` : date;
}

/** % giảm giá: (200000, 150000) -> 25 */
export const discountPercent = (original, sale) => (original > sale ? Math.round((1 - sale / original) * 100) : 0);

/** Nhãn + màu badge cho trạng thái đơn hàng */
export const ORDER_STATUS = {
  PENDING: { label: "Chờ xác nhận", tone: "warning" },
  CONFIRMED: { label: "Đã xác nhận", tone: "brand" },
  SHIPPING: { label: "Đang giao", tone: "brand" },
  DELIVERED: { label: "Đã giao", tone: "success" },
  CANCELLED: { label: "Đã hủy", tone: "danger" },
};
