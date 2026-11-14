// TV4 — F9 · Số liệu nhanh của shop
import { Link } from "react-router-dom";
import { api } from "../../api/client";
import { useFetch } from "../../hooks/useFetch";
import { Loading, ErrorBox, EmptyState } from "../../components/States";
import { StatGrid, StatCard, HBars, pctChange } from "../../components/Stats";
import { formatVND, formatNumber, ORDER_STATUS } from "../../utils/format";

export default function SellerHomePage() {
  const { data, loading, error, reload } = useFetch(() => api.get("/stats/shop/summary"), []);

  return (
    <>
      <div className="row">
        <h1 style={{ fontSize: 22 }}>Tổng quan{data ? ` · ${data.shopName}` : " Kênh người bán"}</h1>
        <span className="spacer" />
        <Link to="/seller/dashboard" className="btn btn-sm btn-outline">Xem doanh thu chi tiết</Link>
      </div>
      {loading && <Loading />}
      {error && <ErrorBox error={error} onRetry={reload} />}
      {data && (
        <>
          <StatGrid>
            <StatCard label="Đơn chờ xác nhận" tone="warning" value={formatNumber(data.pendingOrders)} hint={<Link to="/seller/orders">Xử lý ngay ›</Link>} />
            <StatCard label="Đơn đang xử lý / giao" value={formatNumber(data.processingOrders)} />
            <StatCard label="Doanh thu tháng này" tone="accent" value={formatVND(data.revenueMonth)} delta={pctChange(data.revenueMonth, data.revenueLastMonth)} hint="so với tháng trước" />
            <StatCard label="Đơn tháng này" value={formatNumber(data.ordersMonth)} />
            <StatCard label="Sản phẩm đang bán" tone="success" value={formatNumber(data.activeProducts)} hint={data.avgRating ? `đánh giá TB ${data.avgRating}★` : undefined} />
            <StatCard label={`Sắp hết hàng (≤ ${data.lowStockThreshold})`} tone={data.lowStockProducts ? "warning" : undefined} value={formatNumber(data.lowStockProducts)} />
          </StatGrid>
          <div className="dash-cols">
            <section className="card">
              <div className="card-title">Đơn hàng theo trạng thái</div>
              <HBars format={formatNumber} items={Object.entries(ORDER_STATUS).map(([k, v]) => ({ label: v.label, value: data.ordersByStatus[k] || 0, tone: v.tone === "brand" ? undefined : v.tone }))} />
            </section>
            <section className="card">
              <div className="card-title">Sắp hết hàng</div>
              {!data.lowStock.length ? <EmptyState title="Không có sản phẩm nào sắp hết" /> : (
                <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "flex", flexDirection: "column", gap: 8 }}>
                  {data.lowStock.map((p) => (
                    <li key={p.productId} className="row" style={{ borderBottom: "1px solid var(--border)", paddingBottom: 6 }}>
                      <Link to={`/seller/products/${p.productId}/edit`} style={{ flex: 1, minWidth: 0 }}>{p.name}</Link>
                      <span className={`badge ${p.stock === 0 ? "badge-danger" : "badge-warning"}`}>Còn {p.stock}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </>
      )}
    </>
  );
}
