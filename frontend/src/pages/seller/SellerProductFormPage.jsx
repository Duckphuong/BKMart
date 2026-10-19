// TV1 — F1 · Form thêm / sửa sản phẩm
// Phần "Thông tin cơ bản" -> Oracle PRODUCTS. Phần "Mô tả, thuộc tính, phân loại, ảnh" -> MongoDB product_details.
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api } from "../../api/client";
import { useFetch } from "../../hooks/useFetch";
import { Loading, ErrorBox } from "../../components/States";
import { useToast } from "../../components/Toast";
import { formatVND } from "../../utils/format";
import "./SellerProductFormPage.css";

const EMPTY = { name: "", categoryId: "", price: "", stock: "", thumbnailUrl: "", description: "", imagesText: "", tagsText: "" };
const splitList = (s, sep = /[,\n]/) => [...new Set(s.split(sep).map((x) => x.trim()).filter(Boolean))];
const sig = (options) => JSON.stringify(options);
// "16" -> 16, "1.4" -> 1.4, còn lại giữ chuỗi: Mongo lưu đúng kiểu số để sau này lọc/so sánh được
const parseValue = (v) => (/^-?\d+(\.\d+)?$/.test(v.trim()) ? Number(v) : v.trim());

function cartesian(groups) {
  return groups.reduce((acc, g) => acc.flatMap((o) => g.values.map((v) => ({ ...o, [g.key]: v }))), [{}]);
}

export default function SellerProductFormPage() {
  const { id } = useParams();
  const isEdit = Boolean(id);
  const navigate = useNavigate();
  const toast = useToast();
  const { data: tree } = useFetch(() => api.get("/categories"), []);
  const existing = useFetch(() => (isEdit ? api.get(`/seller/products/${id}`) : null), [id]);

  const [form, setForm] = useState(EMPTY);
  const [attrs, setAttrs] = useState([]);           // [{ key, value }]
  const [groups, setGroups] = useState([]);         // [{ key, valuesText }]  vd { key: "size", valuesText: "S, M, L" }
  const [deltas, setDeltas] = useState({});         // { [chữ ký tổ hợp]: priceDelta }
  const [skus, setSkus] = useState({});             // giữ SKU cũ khi sửa
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  // Đổ dữ liệu cũ vào form khi sửa
  useEffect(() => {
    const p = existing.data;
    if (!p) return;
    const d = p.details;
    setForm({ name: p.name, categoryId: String(p.categoryId), price: String(p.price), stock: String(p.stock), thumbnailUrl: p.thumbnailUrl || "",
      description: d.description || "", imagesText: (d.images || []).join("\n"), tagsText: (d.tags || []).join(", ") });
    setAttrs(Object.entries(d.attributes || {}).map(([key, value]) => ({ key, value: String(value) })));
    const keys = d.variants?.length ? Object.keys(d.variants[0].options) : [];
    setGroups(keys.map((k) => ({ key: k, valuesText: [...new Set(d.variants.map((v) => v.options[k]))].join(", ") })));
    setDeltas(Object.fromEntries((d.variants || []).map((v) => [sig(v.options), v.priceDelta || 0])));
    setSkus(Object.fromEntries((d.variants || []).map((v) => [sig(v.options), v.sku])));
  }, [existing.data]);

  // Gợi ý thuộc tính theo danh mục (aggregate trên Mongo)
  const { data: sugg } = useFetch(() => (form.categoryId ? api.get("/seller/products/attribute-suggestions", { categoryId: form.categoryId }) : null), [form.categoryId]);
  const valueHints = useMemo(() => Object.fromEntries((sugg?.attributes || []).map((a) => [a.key, a.values])), [sugg]);

  const parsedGroups = groups.map((g) => ({ key: g.key.trim(), values: splitList(g.valuesText, /,/) })).filter((g) => g.key && g.values.length);
  const combos = cartesian(parsedGroups).filter((o) => Object.keys(o).length);

  const setField = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const body = {
      name: form.name, categoryId: form.categoryId, price: form.price, stock: form.stock, thumbnailUrl: form.thumbnailUrl,
      description: form.description,
      images: splitList(form.imagesText, /\n/),
      tags: splitList(form.tagsText, /,/),
      attributes: Object.fromEntries(attrs.filter((a) => a.key.trim() && String(a.value).trim()).map((a) => [a.key.trim(), parseValue(String(a.value))])),
      variants: combos.map((options) => ({ options, priceDelta: Number(deltas[sig(options)] || 0), sku: skus[sig(options)] })),
    };
    try {
      const saved = isEdit ? await api.put(`/seller/products/${id}`, body) : await api.post("/seller/products", body);
      toast.success(isEdit ? "Đã lưu thay đổi" : `Đã thêm sản phẩm #${saved.productId}`);
      navigate("/seller/products");
    } catch (err) {
      setError(err);
      toast.error(err.message);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } finally {
      setSaving(false);
    }
  };

  if (isEdit && existing.loading) return <Loading />;
  if (isEdit && existing.error) return <ErrorBox error={existing.error} onRetry={existing.reload} />;

  const fe = error?.fieldErrors || {};
  const otherErrors = (error?.details || []).filter((d) => !["name", "categoryId", "price", "stock", "thumbnailUrl"].includes(d.field));
  const usedKeys = new Set(attrs.map((a) => a.key.trim()));
  const basePrice = Number(form.price) || 0;
  const images = splitList(form.imagesText, /\n/);

  return (
    <form className="product-form" onSubmit={submit} noValidate>
      <div className="row">
        <Link to="/seller/products" className="muted">‹ Sản phẩm của tôi</Link>
        <span className="spacer" />
      </div>
      <h1 style={{ fontSize: 22 }}>{isEdit ? `Sửa sản phẩm #${id}` : "Thêm sản phẩm mới"}</h1>
      {existing.data?.status === "BANNED" && <div className="form-alert">Sản phẩm đang bị quản trị viên cấm bán. Bạn vẫn sửa được thông tin, nhưng không mở bán lại được.</div>}
      {error && (otherErrors.length > 0 || !error.details.length) && (
        <div className="form-alert" role="alert">
          <strong>{error.message}</strong>
          {otherErrors.length > 0 && <ul>{otherErrors.map((d, i) => <li key={i}><code>{d.field}</code>: {d.message}</li>)}</ul>}
        </div>
      )}

      <section className="card form">
        <div className="card-title">Thông tin cơ bản <span className="db-tag">Oracle · PRODUCTS</span></div>
        <div className="field">
          <label htmlFor="pf-name">Tên sản phẩm *</label>
          <input id="pf-name" className={`input ${fe.name ? "invalid" : ""}`} maxLength={200} value={form.name} onChange={setField("name")} placeholder="Vd: Laptop ASUS Vivobook 14 i5 16GB 512GB" />
          {fe.name && <span className="field-error">{fe.name}</span>}
        </div>
        <div className="form-grid">
          <div className="field">
            <label htmlFor="pf-category">Danh mục *</label>
            <select id="pf-category" className={`input ${fe.categoryId ? "invalid" : ""}`} value={form.categoryId} onChange={setField("categoryId")}>
              <option value="">Chọn danh mục</option>
              {tree?.map((r) => (
                <optgroup key={r.id} label={r.name}>
                  {r.children.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </optgroup>
              ))}
            </select>
            {fe.categoryId && <span className="field-error">{fe.categoryId}</span>}
          </div>
          <div className="field">
            <label htmlFor="pf-price">Giá bán (₫) *</label>
            <input id="pf-price" className={`input ${fe.price ? "invalid" : ""}`} type="number" min="1000" step="1000" value={form.price} onChange={setField("price")} />
            {fe.price ? <span className="field-error">{fe.price}</span> : basePrice > 0 && <span className="muted" style={{ fontSize: 12.5 }}>{formatVND(basePrice)}</span>}
          </div>
          <div className="field">
            <label htmlFor="pf-stock">Tồn kho *</label>
            <input id="pf-stock" className={`input ${fe.stock ? "invalid" : ""}`} type="number" min="0" step="1" value={form.stock} onChange={setField("stock")} />
            {fe.stock && <span className="field-error">{fe.stock}</span>}
          </div>
        </div>
      </section>

      <section className="card form">
        <div className="card-title">Hình ảnh &amp; mô tả <span className="db-tag mongo">MongoDB · product_details</span></div>
        <div className="field">
          <label htmlFor="pf-images">Link ảnh (mỗi dòng 1 link, tối đa 9)</label>
          <textarea id="pf-images" className="input" rows={3} value={form.imagesText} onChange={setField("imagesText")} placeholder="https://..." />
          {images.length > 0 && <div className="image-preview">{images.slice(0, 9).map((src) => <img key={src} src={src} alt="" />)}</div>}
        </div>
        <div className="field">
          <label htmlFor="pf-thumb">Ảnh đại diện (để trống: dùng ảnh đầu tiên)</label>
          <input id="pf-thumb" className={`input ${fe.thumbnailUrl ? "invalid" : ""}`} value={form.thumbnailUrl} onChange={setField("thumbnailUrl")} placeholder="https://..." />
          {fe.thumbnailUrl && <span className="field-error">{fe.thumbnailUrl}</span>}
        </div>
        <div className="field">
          <label htmlFor="pf-desc">Mô tả sản phẩm</label>
          <textarea id="pf-desc" className="input" rows={6} maxLength={20000} value={form.description} onChange={setField("description")} />
        </div>
        <div className="field">
          <label htmlFor="pf-tags">Tag (phân cách bằng dấu phẩy, tối đa 10)</label>
          <input id="pf-tags" className="input" value={form.tagsText} onChange={setField("tagsText")} placeholder="laptop, văn phòng, sinh viên" />
        </div>
      </section>

      <section className="card form">
        <div className="card-title">Thuộc tính <span className="db-tag mongo">MongoDB · attributes</span></div>
        <p className="muted" style={{ margin: 0 }}>Mỗi danh mục có bộ thuộc tính riêng (laptop có CPU/RAM, áo có chất liệu...). Lưu trong MongoDB nên không cần sửa cấu trúc bảng.</p>
        {sugg?.attributes?.length > 0 && (
          <div className="row">
            <span className="muted" style={{ fontSize: 13 }}>Gợi ý từ sản phẩm cùng danh mục:</span>
            {sugg.attributes.filter((a) => !usedKeys.has(a.key)).map((a) => (
              <button key={a.key} type="button" className="chip-btn" onClick={() => setAttrs([...attrs, { key: a.key, value: "" }])}>+ {a.key}</button>
            ))}
          </div>
        )}
        {attrs.map((a, i) => (
          <div className="kv-row" key={i}>
            <input className="input" aria-label="Tên thuộc tính" placeholder="Tên (vd: cpu)" value={a.key} onChange={(e) => setAttrs(attrs.map((x, j) => (j === i ? { ...x, key: e.target.value } : x)))} />
            <input className="input" aria-label="Giá trị" placeholder="Giá trị" list={`hint-${i}`} value={a.value} onChange={(e) => setAttrs(attrs.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))} />
            <datalist id={`hint-${i}`}>{(valueHints[a.key.trim()] || []).map((v) => <option key={String(v)} value={String(v)} />)}</datalist>
            <button type="button" className="btn btn-sm btn-danger" onClick={() => setAttrs(attrs.filter((_, j) => j !== i))} aria-label="Xóa thuộc tính">×</button>
          </div>
        ))}
        <div><button type="button" className="btn btn-sm btn-outline" onClick={() => setAttrs([...attrs, { key: "", value: "" }])}>+ Thêm thuộc tính</button></div>
      </section>

      <section className="card form">
        <div className="card-title">Phân loại hàng <span className="db-tag mongo">MongoDB · variants</span></div>
        {groups.map((g, i) => (
          <div className="kv-row" key={i}>
            <input className="input" aria-label="Tên nhóm phân loại" placeholder="Tên nhóm (vd: size)" value={g.key} onChange={(e) => setGroups(groups.map((x, j) => (j === i ? { ...x, key: e.target.value } : x)))} />
            <input className="input" aria-label="Các lựa chọn" placeholder="Các lựa chọn, cách nhau dấu phẩy (vd: S, M, L)" value={g.valuesText} onChange={(e) => setGroups(groups.map((x, j) => (j === i ? { ...x, valuesText: e.target.value } : x)))} />
            <button type="button" className="btn btn-sm btn-danger" onClick={() => setGroups(groups.filter((_, j) => j !== i))} aria-label="Xóa nhóm">×</button>
          </div>
        ))}
        <div className="row">
          {groups.length < 3 && <button type="button" className="btn btn-sm btn-outline" onClick={() => setGroups([...groups, { key: "", valuesText: "" }])}>+ Thêm nhóm phân loại</button>}
          {groups.length < 3 && sugg?.variantOptions?.filter((o) => !groups.some((g) => g.key.trim() === o.key)).map((o) => (
            <button key={o.key} type="button" className="chip-btn" onClick={() => setGroups([...groups, { key: o.key, valuesText: o.values.join(", ") }])}>+ {o.key}</button>
          ))}
        </div>
        {combos.length > 0 && (
          <div className="table-wrap">
            <table className="table">
              <thead><tr>{parsedGroups.map((g) => <th key={g.key}>{g.key}</th>)}<th>Chênh lệch giá (₫)</th><th>Giá bán</th></tr></thead>
              <tbody>
                {combos.map((o) => {
                  const k = sig(o);
                  return (
                    <tr key={k}>
                      {parsedGroups.map((g) => <td key={g.key}>{o[g.key]}</td>)}
                      <td><input className="input" style={{ width: 140, height: 32 }} type="number" step="1000" aria-label="Chênh lệch giá" value={deltas[k] ?? 0} onChange={(e) => setDeltas({ ...deltas, [k]: e.target.value })} /></td>
                      <td>{formatVND(basePrice + Number(deltas[k] || 0))}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {combos.length > 50 && <span className="field-error">Tối đa 50 tổ hợp phân loại (hiện có {combos.length}).</span>}
      </section>

      <div className="form-actions">
        <Link to="/seller/products" className="btn">Hủy</Link>
        <button className="btn btn-primary" disabled={saving}>{saving ? "Đang lưu..." : isEdit ? "Lưu thay đổi" : "Thêm sản phẩm"}</button>
      </div>
    </form>
  );
}
