// TV1 — F2 · Quản lý shop: danh sách kèm số sản phẩm/đơn/doanh thu (JOIN + GROUP BY), khóa/mở khóa
import { useState } from "react";
import { api } from "../../api/client";
import { useFetch } from "../../hooks/useFetch";
import { Loading, ErrorBox, EmptyState } from "../../components/States";
import Pagination from "../../components/Pagination";
import { useConfirm } from "../../components/Modal";
import { useToast } from "../../components/Toast";
import { formatVND, formatNumber, formatDate } from "../../utils/format";

const TABS = [["", "Tất cả"], ["ACTIVE", "Đang hoạt động"], ["LOCKED", "Đã khóa"]];
const SORTS = [["newest", "Mới tham gia"], ["revenue", "Doanh thu cao nhất"], ["orders", "Nhiều đơn nhất"], ["products", "Nhiều sản phẩm nhất"], ["name", "Tên A-Z"]];

export default function AdminShopsPage() {
  const toast = useToast();
  const confirm = useConfirm();
  const [filters, setFilters] = useState({ status: "", q: "", sort: "revenue", page: 1 });
  const [keyword, setKeyword] = useState("");
  const { data, loading, error, reload } = useFetch(() => api.get("/admin/shops", { ...filters, pageSize: 15 }), [filters]);
  const set = (patch) => setFilters((f) => ({ ...f, page: 1, ...patch }));

  const toggle = async (shop) => {
    const locking = shop.status === "ACTIVE";
    const ok = await confirm({
      title: locking ? "Khóa shop?" : "Mở khóa shop?",
      message: locking ? `Shop "${shop.name}" sẽ không thêm/sửa được sản phẩm cho tới khi được mở khóa.` : `Shop "${shop.name}" sẽ hoạt động lại bình thường.`,
      confirmText: locking ? "Khóa shop" : "Mở khóa", danger: locking,
    });
    if (!ok) return;
    try {
      await api.patch(`/admin/shops/${shop.shopId}/status`, { status: locking ? "LOCKED" : "ACTIVE" });
      toast.success(locking ? "Đã khóa shop" : "Đã mở khóa shop");
      reload();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const counts = data?.statusCounts || {};
  const countOf = (s) => (s ? counts[s] || 0 : Object.values(counts).reduce((a, b) => a + b, 0));

  return (
    <>
      <h1 style={{ fontSize: 22 }}>Quản lý shop</h1>
      <section className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div className="row">
          {TABS.map(([v, label]) => (
            <button key={v} className={`btn btn-sm ${filters.status === v ? "btn-primary" : ""}`} onClick={() => set({ status: v })}>
              {label} ({countOf(v)})
            </button>
          ))}
          <span className="spacer" />
          <form className="row" onSubmit={(e) => { e.preventDefault(); set({ q: keyword.trim() }); }}>
            <input id="shop-search" className="input" style={{ width: 240, height: 34 }} placeholder="Tên shop hoặc email chủ shop" value={keyword} onChange={(e) => setKeyword(e.target.value)} aria-label="Tìm shop" />
            <button className="btn btn-sm">Tìm</button>
          </form>
          <select id="shop-sort" className="input" style={{ width: 190, height: 34 }} value={filters.sort} onChange={(e) => set({ sort: e.target.value })} aria-label="Sắp xếp">
            {SORTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </div>

        {loading && <Loading />}
        {error && <ErrorBox error={error} onRetry={reload} />}
        {data && !data.items.length && <EmptyState title="Không có shop phù hợp" />}
        {data?.items.length > 0 && (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Shop</th><th>Chủ shop</th><th style={{ textAlign: "right" }}>Sản phẩm</th><th style={{ textAlign: "right" }}>Đơn hàng</th><th style={{ textAlign: "right" }}>Doanh thu (đã giao)</th><th>Tham gia</th><th>Trạng thái</th><th></th></tr></thead>
              <tbody>
                {data.items.map((s) => (
                  <tr key={s.shopId}>
                    <td><strong>{s.name}</strong><div className="muted" style={{ fontSize: 12 }}>{s.address}</div></td>
                    <td>{s.ownerName}<div className="muted" style={{ fontSize: 12 }}>{s.ownerEmail}</div></td>
                    <td style={{ textAlign: "right" }}>{formatNumber(s.productCount)}</td>
                    <td style={{ textAlign: "right" }}>{formatNumber(s.orderCount)}</td>
                    <td style={{ textAlign: "right" }} className="price">{formatVND(s.revenue)}</td>
                    <td>{formatDate(s.createdAt, { time: false })}</td>
                    <td><span className={`badge ${s.status === "ACTIVE" ? "badge-success" : "badge-danger"}`}>{s.status === "ACTIVE" ? "Hoạt động" : "Đã khóa"}</span></td>
                    <td><button className={`btn btn-sm ${s.status === "ACTIVE" ? "btn-danger" : "btn-outline"}`} onClick={() => toggle(s)}>{s.status === "ACTIVE" ? "Khóa" : "Mở khóa"}</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && <Pagination page={data.page} totalPages={data.totalPages} onChange={(page) => setFilters((f) => ({ ...f, page }))} />}
      </section>
    </>
  );
}
