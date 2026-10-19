// TV1 — F1 · Người bán quản lý sản phẩm: danh sách, lọc, ẩn/hiện, xóa
import { useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../../api/client";
import { useFetch } from "../../hooks/useFetch";
import { Loading, ErrorBox, EmptyState } from "../../components/States";
import Pagination from "../../components/Pagination";
import Rating from "../../components/Rating";
import { useConfirm } from "../../components/Modal";
import { useToast } from "../../components/Toast";
import { formatVND, formatNumber, formatDate } from "../../utils/format";

const STATUS = {
  ACTIVE: { label: "Đang bán", tone: "success" },
  HIDDEN: { label: "Đã ẩn", tone: "" },
  BANNED: { label: "Bị cấm", tone: "danger" },
};
const TABS = [
  { key: "all", label: "Tất cả", count: "total", filter: {} },
  { key: "active", label: "Đang bán", count: "active", filter: { status: "ACTIVE" } },
  { key: "hidden", label: "Đã ẩn", count: "hidden", filter: { status: "HIDDEN" } },
  { key: "banned", label: "Bị cấm", count: "banned", filter: { status: "BANNED" } },
  { key: "low", label: "Sắp hết hàng (≤ 10)", count: "lowStock", filter: { lowStock: 1 } },
];
const SORTS = [["newest", "Mới thêm"], ["updated", "Mới cập nhật"], ["bestSelling", "Bán chạy"], ["priceAsc", "Giá tăng dần"], ["priceDesc", "Giá giảm dần"], ["stockAsc", "Tồn kho ít nhất"]];

export default function SellerProductsPage() {
  const toast = useToast();
  const confirm = useConfirm();
  const [tab, setTab] = useState("all");
  const [filters, setFilters] = useState({ q: "", categoryId: "", sort: "newest", page: 1 });
  const [keyword, setKeyword] = useState("");
  const tabFilter = TABS.find((t) => t.key === tab).filter;
  const { data, loading, error, reload } = useFetch(() => api.get("/seller/products", { ...filters, ...tabFilter, pageSize: 10 }), [filters, tab]);
  const { data: tree } = useFetch(() => api.get("/categories"), []);
  const set = (patch) => setFilters((f) => ({ ...f, page: 1, ...patch }));

  const toggleStatus = async (p) => {
    const next = p.status === "ACTIVE" ? "HIDDEN" : "ACTIVE";
    try {
      await api.patch(`/seller/products/${p.productId}/status`, { status: next });
      toast.success(next === "HIDDEN" ? "Đã ẩn sản phẩm khỏi cửa hàng" : "Sản phẩm đã được bán trở lại");
      reload();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const remove = async (p) => {
    const ok = await confirm({ title: "Xóa sản phẩm?", message: `Xóa vĩnh viễn "${p.name}" (cả dữ liệu ở Oracle và MongoDB). Sản phẩm đã có người mua thì chỉ có thể ẩn.`, confirmText: "Xóa", danger: true });
    if (!ok) return;
    try {
      await api.del(`/seller/products/${p.productId}`);
      toast.success("Đã xóa sản phẩm");
      reload();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const summary = data?.summary;

  return (
    <>
      <div className="row">
        <h1 style={{ fontSize: 22 }}>Sản phẩm của tôi</h1>
        <span className="spacer" />
        <Link to="/seller/products/new" className="btn btn-primary">+ Thêm sản phẩm</Link>
      </div>

      <section className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div className="row" role="tablist" aria-label="Lọc theo trạng thái">
          {TABS.map((t) => (
            <button key={t.key} role="tab" aria-selected={tab === t.key} className={`btn btn-sm ${tab === t.key ? "btn-primary" : ""}`}
              onClick={() => { setTab(t.key); set({}); }}>
              {t.label}{summary ? ` (${summary[t.count] ?? 0})` : ""}
            </button>
          ))}
        </div>
        <div className="row">
          <form className="row" onSubmit={(e) => { e.preventDefault(); set({ q: keyword.trim() }); }}>
            <input id="product-search" className="input" style={{ width: 260, height: 34 }} placeholder="Tìm theo tên sản phẩm" value={keyword} onChange={(e) => setKeyword(e.target.value)} aria-label="Tìm theo tên" />
            <button className="btn btn-sm">Tìm</button>
          </form>
          <select id="product-category" className="input" style={{ width: 200, height: 34 }} value={filters.categoryId} onChange={(e) => set({ categoryId: e.target.value })} aria-label="Danh mục">
            <option value="">Tất cả danh mục</option>
            {tree?.map((r) => (
              <optgroup key={r.id} label={r.name}>
                {r.children.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </optgroup>
            ))}
          </select>
          <span className="spacer" />
          <select id="product-sort" className="input" style={{ width: 170, height: 34 }} value={filters.sort} onChange={(e) => set({ sort: e.target.value })} aria-label="Sắp xếp">
            {SORTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </div>

        {loading && <Loading />}
        {error && <ErrorBox error={error} onRetry={reload} />}
        {data && !data.items.length && (
          <EmptyState title="Không có sản phẩm phù hợp" description="Thử bỏ bớt bộ lọc, hoặc thêm sản phẩm mới."
            action={<Link to="/seller/products/new" className="btn btn-primary">+ Thêm sản phẩm</Link>} />
        )}
        {data?.items.length > 0 && (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Sản phẩm</th><th style={{ textAlign: "right" }}>Giá</th><th style={{ textAlign: "right" }}>Kho</th><th style={{ textAlign: "right" }}>Đã bán</th><th>Đánh giá</th><th>Trạng thái</th><th>Cập nhật</th><th></th></tr></thead>
              <tbody>
                {data.items.map((p) => (
                  <tr key={p.productId}>
                    <td>
                      <div className="row" style={{ flexWrap: "nowrap", alignItems: "flex-start" }}>
                        <img src={p.thumbnailUrl} alt="" width="48" height="48" style={{ borderRadius: 4, objectFit: "cover", flex: "none" }} loading="lazy" />
                        <div style={{ minWidth: 0 }}>
                          <div style={{ maxWidth: 340 }}>{p.name}</div>
                          <div className="muted" style={{ fontSize: 12 }}>#{p.productId} · {p.categoryName}</div>
                        </div>
                      </div>
                    </td>
                    <td style={{ textAlign: "right" }}>{formatVND(p.price)}</td>
                    <td style={{ textAlign: "right", color: p.stock <= 10 ? "var(--danger)" : undefined, fontWeight: p.stock <= 10 ? 600 : 400 }}>{formatNumber(p.stock)}</td>
                    <td style={{ textAlign: "right" }}>{formatNumber(p.soldCount)}</td>
                    <td>{p.ratingCount > 0 ? <span className="row" style={{ gap: 4 }}><Rating value={p.ratingAvg} size={12} /> <span className="muted">({p.ratingCount})</span></span> : <span className="muted">Chưa có</span>}</td>
                    <td><span className={`badge ${STATUS[p.status].tone ? `badge-${STATUS[p.status].tone}` : ""}`}>{STATUS[p.status].label}</span></td>
                    <td className="muted">{formatDate(p.updatedAt)}</td>
                    <td>
                      <div className="row" style={{ flexWrap: "nowrap", gap: 6 }}>
                        <Link to={`/seller/products/${p.productId}/edit`} className="btn btn-sm">Sửa</Link>
                        {p.status !== "BANNED" && <button className="btn btn-sm" onClick={() => toggleStatus(p)}>{p.status === "ACTIVE" ? "Ẩn" : "Hiện"}</button>}
                        <button className="btn btn-sm btn-danger" onClick={() => remove(p)}>Xóa</button>
                      </div>
                    </td>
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
