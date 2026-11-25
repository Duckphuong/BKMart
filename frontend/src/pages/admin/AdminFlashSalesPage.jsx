// TV4 — F8 · Quản lý flash sale: danh sách đợt (đang chạy / sắp tới / đã kết thúc), tạo đợt mới, xóa đợt chưa bán.
import { useState } from "react";
import { api } from "../../api/client";
import { useFetch } from "../../hooks/useFetch";
import { Loading, ErrorBox, EmptyState } from "../../components/States";
import Pagination from "../../components/Pagination";
import { useConfirm } from "../../components/Modal";
import { useToast } from "../../components/Toast";
import { SoldBar } from "../../components/FlashSale";
import { formatVND, formatNumber, formatDate, discountPercent } from "../../utils/format";

const TABS = [["", "Tất cả"], ["RUNNING", "Đang diễn ra"], ["UPCOMING", "Sắp diễn ra"], ["ENDED", "Đã kết thúc"]];
const STATUS = { RUNNING: ["Đang diễn ra", "badge-success"], UPCOMING: ["Sắp diễn ra", "badge-brand"], ENDED: ["Đã kết thúc", ""] };

// <input type="datetime-local"> dùng giờ địa phương, không có múi giờ
const toLocalInput = (d) => {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};
const emptyForm = () => {
  const start = new Date(Date.now() + 10 * 60 * 1000);
  start.setSeconds(0, 0);
  return { salePrice: "", quantity: "10", startAt: toLocalInput(start), endAt: toLocalInput(new Date(start.getTime() + 2 * 3600 * 1000)) };
};

function CreateForm({ onCreated }) {
  const toast = useToast();
  const [keyword, setKeyword] = useState("");
  const [results, setResults] = useState(null);
  const [searching, setSearching] = useState(false);
  const [product, setProduct] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const search = async (e) => {
    e.preventDefault();
    setSearching(true);
    try {
      const r = await api.get("/products", { q: keyword.trim(), inStock: 1, sort: "bestSelling", pageSize: 8 });
      setResults(r.items);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSearching(false);
    }
  };

  const pick = (p) => {
    setProduct(p);
    setResults(null);
    setErrors({});
    setForm((f) => ({ ...f, salePrice: String(Math.round((p.price * 0.6) / 1000) * 1000 || ""), quantity: String(Math.min(10, p.stock)) }));
  };

  const submit = async (e) => {
    e.preventDefault();
    if (!product) return setErrors({ productId: "Chọn sản phẩm" });
    setSaving(true);
    setErrors({});
    try {
      await api.post("/admin/flash-sales", {
        productId: product.productId,
        salePrice: Number(form.salePrice),
        quantity: Number(form.quantity),
        startAt: new Date(form.startAt).toISOString(),
        endAt: new Date(form.endAt).toISOString(),
      });
      toast.success("Đã tạo đợt flash sale");
      setProduct(null);
      setForm(emptyForm());
      onCreated();
    } catch (err) {
      if (Object.keys(err.fieldErrors).length) setErrors(err.fieldErrors);
      else toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const off = product && form.salePrice ? discountPercent(product.price, Number(form.salePrice)) : 0;

  return (
    <section className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div className="card-title" style={{ marginBottom: 0 }}>Tạo đợt flash sale</div>
      <form className="row" onSubmit={search}>
        <input className="input" style={{ maxWidth: 360 }} placeholder="Tìm sản phẩm theo tên (để trống = bán chạy nhất)" value={keyword} onChange={(e) => setKeyword(e.target.value)} aria-label="Tìm sản phẩm" />
        <button className="btn btn-sm" disabled={searching}>{searching ? "Đang tìm..." : "Tìm"}</button>
      </form>
      {results && !results.length && <span className="muted">Không có sản phẩm còn hàng phù hợp.</span>}
      {results?.length > 0 && (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Sản phẩm</th><th>Shop</th><th style={{ textAlign: "right" }}>Giá</th><th style={{ textAlign: "right" }}>Tồn kho</th><th></th></tr></thead>
            <tbody>
              {results.map((p) => (
                <tr key={p.productId}>
                  <td>{p.name}</td>
                  <td className="muted">{p.shopName}</td>
                  <td style={{ textAlign: "right" }}>{formatVND(p.price)}</td>
                  <td style={{ textAlign: "right" }}>{formatNumber(p.stock)}</td>
                  <td><button type="button" className="btn btn-sm btn-outline" onClick={() => pick(p)}>Chọn</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <form className="form" onSubmit={submit} noValidate>
        <div className="field">
          <label>Sản phẩm đã chọn</label>
          {product
            ? <div><strong>{product.name}</strong> <span className="muted">· giá gốc {formatVND(product.price)} · tồn kho {formatNumber(product.stock)}</span></div>
            : <span className="muted">Chưa chọn — tìm và bấm "Chọn" ở bảng trên</span>}
          {errors.productId && <span className="field-error">{errors.productId}</span>}
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 12 }}>
          <div className="field">
            <label htmlFor="fs-price">Giá sale (₫) {off > 0 && <span className="badge badge-danger">-{off}%</span>}</label>
            <input id="fs-price" className={`input ${errors.salePrice ? "invalid" : ""}`} type="number" min="1000" step="1000" value={form.salePrice} onChange={set("salePrice")} />
            {errors.salePrice && <span className="field-error">{errors.salePrice}</span>}
          </div>
          <div className="field">
            <label htmlFor="fs-qty">Số suất</label>
            <input id="fs-qty" className={`input ${errors.quantity ? "invalid" : ""}`} type="number" min="1" value={form.quantity} onChange={set("quantity")} />
            {errors.quantity && <span className="field-error">{errors.quantity}</span>}
          </div>
          <div className="field">
            <label htmlFor="fs-start">Bắt đầu</label>
            <input id="fs-start" className={`input ${errors.startAt ? "invalid" : ""}`} type="datetime-local" value={form.startAt} onChange={set("startAt")} />
            {errors.startAt && <span className="field-error">{errors.startAt}</span>}
          </div>
          <div className="field">
            <label htmlFor="fs-end">Kết thúc</label>
            <input id="fs-end" className={`input ${errors.endAt ? "invalid" : ""}`} type="datetime-local" value={form.endAt} onChange={set("endAt")} />
            {errors.endAt && <span className="field-error">{errors.endAt}</span>}
          </div>
        </div>
        <div><button className="btn btn-primary" disabled={saving}>{saving ? "Đang tạo..." : "Tạo đợt flash sale"}</button></div>
      </form>
    </section>
  );
}

export default function AdminFlashSalesPage() {
  const toast = useToast();
  const confirm = useConfirm();
  const [filters, setFilters] = useState({ status: "", page: 1 });
  const { data, loading, error, reload } = useFetch(() => api.get("/admin/flash-sales", { ...filters, pageSize: 10 }), [filters]);
  const counts = data?.statusCounts || {};
  const countOf = (s) => (s ? counts[s] || 0 : Object.values(counts).reduce((a, b) => a + b, 0));

  const remove = async (s) => {
    const ok = await confirm({ title: "Xóa đợt flash sale?", message: `Đợt "${s.productName}" (${formatDate(s.startAt)}) sẽ bị xóa. Chỉ xóa được đợt chưa bán suất nào.`, confirmText: "Xóa", danger: true });
    if (!ok) return;
    try {
      await api.del(`/admin/flash-sales/${s.flashSaleId}`);
      toast.success("Đã xóa đợt flash sale");
      reload();
    } catch (err) {
      toast.error(err.message);
    }
  };

  return (
    <>
      <h1 style={{ fontSize: 22 }}>Quản lý flash sale</h1>
      <CreateForm onCreated={reload} />
      <section className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div className="row">
          {TABS.map(([v, label]) => (
            <button key={v} className={`btn btn-sm ${filters.status === v ? "btn-primary" : ""}`} onClick={() => setFilters({ status: v, page: 1 })}>
              {label} ({countOf(v)})
            </button>
          ))}
          <span className="spacer" />
          <button className="btn btn-sm" onClick={reload}>Làm mới</button>
        </div>
        {loading && <Loading />}
        {error && <ErrorBox error={error} onRetry={reload} />}
        {data && !data.items.length && <EmptyState title="Chưa có đợt flash sale nào" />}
        {data?.items.length > 0 && (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Sản phẩm</th><th style={{ textAlign: "right" }}>Giá sale</th><th style={{ minWidth: 150 }}>Đã bán</th><th style={{ textAlign: "right" }}>Doanh thu</th><th>Thời gian</th><th>Trạng thái</th><th></th></tr></thead>
              <tbody>
                {data.items.map((s) => (
                  <tr key={s.flashSaleId}>
                    <td><strong>{s.productName}</strong><div className="muted" style={{ fontSize: 12 }}>#{s.flashSaleId} · {s.shopName}</div></td>
                    <td style={{ textAlign: "right" }}><span className="price">{formatVND(s.salePrice)}</span><div className="muted" style={{ fontSize: 12 }}><s>{formatVND(s.originalPrice)}</s></div></td>
                    <td><SoldBar sold={s.sold} quantity={s.quantity} /></td>
                    <td style={{ textAlign: "right" }}>{formatVND(s.revenue)}</td>
                    <td style={{ fontSize: 13, whiteSpace: "nowrap" }}>{formatDate(s.startAt)}<br /><span className="muted">→ {formatDate(s.endAt)}</span></td>
                    <td><span className={`badge ${STATUS[s.status][1]}`}>{STATUS[s.status][0]}</span></td>
                    <td>{s.sold === 0 && <button className="btn btn-sm btn-danger" onClick={() => remove(s)}>Xóa</button>}</td>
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
