// TV4 — F9 · Dashboard thống kê toàn sàn
//   Doanh thu theo tháng (SUM ... GROUP BY TRUNC(created_at,'MM'))   — loại h
//   Top shop theo doanh thu (JOIN + GROUP BY)                           — loại f, h
//   Sản phẩm bán chạy hơn mức trung bình (subquery)                      — loại g
//   Khách chưa từng mua (NOT EXISTS)                                     — loại g
import { useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../../api/client";
import { useFetch } from "../../hooks/useFetch";
import { Loading, ErrorBox, EmptyState } from "../../components/States";
import Pagination from "../../components/Pagination";
import { BarChart, StatGrid, StatCard } from "../../components/Stats";
import { formatVND, formatNumber, formatDate } from "../../utils/format";

const RANGES = [[3, "3 tháng"], [6, "6 tháng"], [12, "12 tháng"], [24, "24 tháng"]];
const monthLabel = (m) => `T${Number(m.slice(5))}/${m.slice(2, 4)}`;

export default function AdminDashboardPage() {
  const [months, setMonths] = useState(12);
  const [buyerPage, setBuyerPage] = useState(1);
  const revenue = useFetch(() => api.get("/stats/admin/revenue", { months }), [months]);
  const shops = useFetch(() => api.get("/stats/admin/top-shops", { months, limit: 10 }), [months]);
  const products = useFetch(() => api.get("/stats/admin/top-products", { limit: 10 }), []);
  const buyers = useFetch(() => api.get("/stats/admin/inactive-buyers", { page: buyerPage, pageSize: 8 }), [buyerPage]);

  return (
    <>
      <div className="row">
        <h1 style={{ fontSize: 22 }}>Thống kê toàn sàn</h1>
        <span className="spacer" />
        <div className="range-bar" role="group" aria-label="Khoảng thời gian">
          {RANGES.map(([v, l]) => (
            <button key={v} className={`btn btn-sm ${months === v ? "btn-primary" : ""}`} onClick={() => setMonths(v)}>{l}</button>
          ))}
        </div>
      </div>

      <section className="card">
        <div className="card-title">Doanh thu theo tháng (đơn không bị hủy)</div>
        {revenue.loading && <Loading />}
        {revenue.error && <ErrorBox error={revenue.error} onRetry={revenue.reload} />}
        {revenue.data && (
          <div className="dash-stack">
            <StatGrid>
              <StatCard label={`Tổng doanh thu ${months} tháng`} tone="accent" value={formatVND(revenue.data.totalRevenue)} />
              <StatCard label="Tổng số đơn" value={formatNumber(revenue.data.totalOrders)} />
              <StatCard label="Giá trị trung bình / đơn" value={formatVND(revenue.data.totalOrders ? revenue.data.totalRevenue / revenue.data.totalOrders : 0)} />
            </StatGrid>
            <BarChart ariaLabel="Doanh thu toàn sàn theo tháng" format={formatVND}
              data={revenue.data.items.map((m) => ({ label: m.month, shortLabel: monthLabel(m.month), value: m.revenue, sub: `${formatNumber(m.orderCount)} đơn · đã giao ${formatVND(m.deliveredRevenue)}` }))} />
          </div>
        )}
      </section>

      <div className="dash-cols">
        <section className="card">
          <div className="card-title">Top shop theo doanh thu ({months} tháng)</div>
          {shops.loading && <Loading />}
          {shops.error && <ErrorBox error={shops.error} onRetry={shops.reload} />}
          {shops.data && !shops.data.items.length && <EmptyState title="Chưa có đơn hàng trong khoảng này" />}
          {shops.data?.items.length > 0 && (
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>#</th><th>Shop</th><th style={{ textAlign: "right" }}>Đơn</th><th style={{ textAlign: "right" }}>TB/đơn</th><th style={{ textAlign: "right" }}>Doanh thu</th></tr></thead>
                <tbody>
                  {shops.data.items.map((s, i) => (
                    <tr key={s.shopId}>
                      <td>{i + 1}</td>
                      <td><strong>{s.name}</strong>{s.status === "LOCKED" && <span className="badge badge-danger" style={{ marginLeft: 6 }}>Đã khóa</span>}<div className="muted" style={{ fontSize: 12 }}>{s.ownerName}</div></td>
                      <td style={{ textAlign: "right" }}>{formatNumber(s.orderCount)}</td>
                      <td style={{ textAlign: "right" }}>{formatVND(s.avgOrderValue)}</td>
                      <td style={{ textAlign: "right" }} className="price">{formatVND(s.revenue)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="card">
          <div className="card-title">Khách chưa từng mua</div>
          <p className="muted" style={{ marginTop: 0, fontSize: 13 }}>Người mua không có đơn nào (NOT EXISTS) — đối tượng gửi voucher kích cầu.</p>
          {buyers.loading && <Loading />}
          {buyers.error && <ErrorBox error={buyers.error} onRetry={buyers.reload} />}
          {buyers.data && !buyers.data.items.length && <EmptyState title="Mọi người mua đều đã đặt hàng" />}
          {buyers.data?.items.length > 0 && (
            <>
              <div className="muted" style={{ fontSize: 13, marginBottom: 6 }}>Tổng: <strong>{formatNumber(buyers.data.total)}</strong> người</div>
              <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "flex", flexDirection: "column", gap: 8 }}>
                {buyers.data.items.map((u) => (
                  <li key={u.userId} style={{ borderBottom: "1px solid var(--border)", paddingBottom: 6 }}>
                    <strong>{u.fullName}</strong>
                    <div className="muted" style={{ fontSize: 12 }}>{u.email} · tham gia {formatDate(u.createdAt, { time: false })}</div>
                  </li>
                ))}
              </ul>
              <Pagination page={buyers.data.page} totalPages={buyers.data.totalPages} onChange={setBuyerPage} />
            </>
          )}
        </section>
      </div>

      <section className="card">
        <div className="card-title">Sản phẩm bán chạy hơn mức trung bình</div>
        {products.loading && <Loading />}
        {products.error && <ErrorBox error={products.error} onRetry={products.reload} />}
        {products.data && !products.data.items.length && <EmptyState title="Chưa có dữ liệu bán hàng" />}
        {products.data?.items.length > 0 && (
          <>
            <p className="muted" style={{ marginTop: 0, fontSize: 13 }}>Mỗi sản phẩm đã bán trung bình <strong>{formatNumber(products.data.avgQty)}</strong> cái. Dưới đây là top 10 sản phẩm vượt mức này (subquery trong WHERE).</p>
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>#</th><th>Sản phẩm</th><th>Shop</th><th style={{ textAlign: "right" }}>Đã bán</th><th style={{ textAlign: "right" }}>Doanh thu</th></tr></thead>
                <tbody>
                  {products.data.items.map((p, i) => (
                    <tr key={p.productId}>
                      <td>{i + 1}</td>
                      <td><Link to={`/products/${p.productId}`}>{p.name}</Link></td>
                      <td className="muted">{p.shopName}</td>
                      <td style={{ textAlign: "right" }}>{formatNumber(p.soldQty)} <span className="muted" style={{ fontSize: 12 }}>(×{(p.soldQty / (products.data.avgQty || 1)).toFixed(1)})</span></td>
                      <td style={{ textAlign: "right" }} className="price">{formatVND(p.revenue)}</td>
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
