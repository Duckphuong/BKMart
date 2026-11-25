// TV4 — F9 · Thống kê của shop
//   Doanh thu theo tháng (SUM ... GROUP BY TRUNC(created_at,'MM'))   — loại h
//   Top sản phẩm bán chạy hơn mức trung bình của shop (subquery)        — loại g
import { useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../../api/client";
import { useFetch } from "../../hooks/useFetch";
import { Loading, ErrorBox, EmptyState } from "../../components/States";
import { BarChart, StatGrid, StatCard } from "../../components/Stats";
import { formatVND, formatNumber } from "../../utils/format";

const thisMonth = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; };
const monthsAgo = (n) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; };
const monthLabel = (m) => `T${Number(m.slice(5))}/${m.slice(2, 4)}`;

export default function SellerDashboardPage() {
  const [range, setRange] = useState({ from: monthsAgo(11), to: thisMonth() });
  const [draft, setDraft] = useState(range);
  const revenue = useFetch(() => api.get("/stats/shop/revenue", range), [range]);
  const products = useFetch(() => api.get("/stats/shop/top-products", { limit: 10 }), []);

  return (
    <>
      <div className="row">
        <h1 style={{ fontSize: 22 }}>Doanh thu</h1>
        <span className="spacer" />
        <form className="range-bar" onSubmit={(e) => { e.preventDefault(); setRange(draft); }}>
          <label htmlFor="rv-from" className="muted">Từ</label>
          <input id="rv-from" type="month" className="input" style={{ width: 160, height: 34 }} value={draft.from} max={draft.to} onChange={(e) => setDraft((d) => ({ ...d, from: e.target.value }))} />
          <label htmlFor="rv-to" className="muted">đến</label>
          <input id="rv-to" type="month" className="input" style={{ width: 160, height: 34 }} value={draft.to} min={draft.from} onChange={(e) => setDraft((d) => ({ ...d, to: e.target.value }))} />
          <button className="btn btn-sm btn-primary">Xem</button>
        </form>
      </div>

      <section className="card">
        <div className="card-title">Doanh thu theo tháng (đơn không bị hủy)</div>
        {revenue.loading && <Loading />}
        {revenue.error && <ErrorBox error={revenue.error} onRetry={revenue.reload} />}
        {revenue.data && (
          <div className="dash-stack">
            <StatGrid>
              <StatCard label="Tổng doanh thu" tone="accent" value={formatVND(revenue.data.totalRevenue)} />
              <StatCard label="Tổng số đơn" value={formatNumber(revenue.data.totalOrders)} />
              <StatCard label="Giá trị trung bình / đơn" value={formatVND(revenue.data.totalOrders ? revenue.data.totalRevenue / revenue.data.totalOrders : 0)} />
            </StatGrid>
            {revenue.data.totalOrders === 0
              ? <EmptyState title="Chưa có đơn hàng trong khoảng thời gian này" />
              : <BarChart ariaLabel="Doanh thu của shop theo tháng" format={formatVND}
                  data={revenue.data.items.map((m) => ({ label: m.month, shortLabel: monthLabel(m.month), value: m.revenue, sub: `${formatNumber(m.orderCount)} đơn · đã giao ${formatVND(m.deliveredRevenue)}` }))} />}
          </div>
        )}
      </section>

      <section className="card">
        <div className="card-title">Sản phẩm bán chạy hơn mức trung bình của shop</div>
        {products.loading && <Loading />}
        {products.error && <ErrorBox error={products.error} onRetry={products.reload} />}
        {products.data && !products.data.items.length && <EmptyState title="Chưa có dữ liệu bán hàng" />}
        {products.data?.items.length > 0 && (
          <>
            <p className="muted" style={{ marginTop: 0, fontSize: 13 }}>Trung bình mỗi sản phẩm của shop bán được <strong>{formatNumber(products.data.avgQty)}</strong> cái.</p>
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>#</th><th>Sản phẩm</th><th style={{ textAlign: "right" }}>Đã bán</th><th style={{ textAlign: "right" }}>Doanh thu</th><th style={{ textAlign: "right" }}>Tồn kho</th></tr></thead>
                <tbody>
                  {products.data.items.map((p, i) => (
                    <tr key={p.productId}>
                      <td>{i + 1}</td>
                      <td><Link to={`/products/${p.productId}`}>{p.name}</Link></td>
                      <td style={{ textAlign: "right" }}>{formatNumber(p.soldQty)}</td>
                      <td style={{ textAlign: "right" }} className="price">{formatVND(p.revenue)}</td>
                      <td style={{ textAlign: "right" }}>{p.stock <= 10 ? <span className="badge badge-warning">{p.stock}</span> : formatNumber(p.stock)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    </>
  );
}
