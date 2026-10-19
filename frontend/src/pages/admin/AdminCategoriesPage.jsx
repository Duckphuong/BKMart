// TV1 — F2 · Quản lý danh mục (cây 2 cấp)
import { useState } from "react";
import { api } from "../../api/client";
import { useFetch } from "../../hooks/useFetch";
import { Loading, ErrorBox } from "../../components/States";
import Modal, { useConfirm } from "../../components/Modal";
import { useToast } from "../../components/Toast";

const EMPTY = { name: "", slug: "", parentId: "" };

export default function AdminCategoriesPage() {
  const { data: tree, loading, error, reload } = useFetch(() => api.get("/categories"), []);
  const toast = useToast();
  const confirm = useConfirm();
  const [editing, setEditing] = useState(null); // null | { id?, name, slug, parentId }
  const [formError, setFormError] = useState(null);
  const [saving, setSaving] = useState(false);

  const openCreate = (parentId = "") => { setFormError(null); setEditing({ ...EMPTY, parentId }); };
  const openEdit = (c, parentId) => { setFormError(null); setEditing({ id: c.id, name: c.name, slug: c.slug, parentId: parentId ?? "" }); };

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    const body = { name: editing.name, slug: editing.slug, parentId: editing.parentId ? Number(editing.parentId) : null };
    try {
      if (editing.id) await api.put(`/categories/${editing.id}`, body);
      else await api.post("/categories", body);
      toast.success(editing.id ? "Đã cập nhật danh mục" : "Đã thêm danh mục");
      setEditing(null);
      reload();
    } catch (err) {
      setFormError(err);
    } finally {
      setSaving(false);
    }
  };

  const remove = async (c) => {
    if (!(await confirm({ title: "Xóa danh mục?", message: `Xóa "${c.name}". Chỉ xóa được khi không còn danh mục con và sản phẩm.`, confirmText: "Xóa", danger: true }))) return;
    try {
      await api.del(`/categories/${c.id}`);
      toast.success("Đã xóa danh mục");
      reload();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const fe = formError?.fieldErrors || {};
  const rows = tree?.flatMap((root) => [{ ...root, depth: 0 }, ...root.children.map((c) => ({ ...c, depth: 1, parentId: root.id }))]) || [];

  return (
    <>
      <div className="row">
        <h1 style={{ fontSize: 22 }}>Quản lý danh mục</h1>
        <span className="spacer" />
        <button className="btn btn-primary" onClick={() => openCreate("")}>+ Thêm danh mục gốc</button>
      </div>
      <section className="card" style={{ padding: 0 }}>
        {loading && <Loading />}
        {error && <ErrorBox error={error} onRetry={reload} />}
        {tree && (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Tên danh mục</th><th>Slug</th><th style={{ textAlign: "right" }}>Sản phẩm đang bán</th><th style={{ width: 1 }}></th></tr></thead>
              <tbody>
                {rows.map((c) => (
                  <tr key={c.id} style={c.depth === 0 ? { background: "var(--bg)" } : undefined}>
                    <td style={{ paddingLeft: 12 + c.depth * 28, fontWeight: c.depth === 0 ? 600 : 400 }}>{c.depth === 1 && <span className="muted">└ </span>}{c.name}</td>
                    <td><code>{c.slug}</code></td>
                    <td style={{ textAlign: "right" }}>{c.productCount}</td>
                    <td>
                      <div className="row" style={{ flexWrap: "nowrap", gap: 6 }}>
                        {c.depth === 0 && <button className="btn btn-sm btn-outline" onClick={() => openCreate(c.id)}>+ Con</button>}
                        <button className="btn btn-sm" onClick={() => openEdit(c, c.parentId)}>Sửa</button>
                        <button className="btn btn-sm btn-danger" onClick={() => remove(c)}>Xóa</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <Modal open={!!editing} title={editing?.id ? "Sửa danh mục" : "Thêm danh mục"} onClose={() => setEditing(null)}
        footer={<>
          <button className="btn" onClick={() => setEditing(null)}>Hủy</button>
          <button className="btn btn-primary" form="category-form" disabled={saving}>{saving ? "Đang lưu..." : "Lưu"}</button>
        </>}>
        {editing && (
          <form id="category-form" className="form" onSubmit={save} noValidate>
            {formError && !formError.details.length && <div className="field-error">{formError.message}</div>}
            <div className="field">
              <label htmlFor="cat-name">Tên danh mục *</label>
              <input id="cat-name" className={`input ${fe.name ? "invalid" : ""}`} value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
              {fe.name && <span className="field-error">{fe.name}</span>}
            </div>
            <div className="field">
              <label htmlFor="cat-slug">Slug (đường dẫn)</label>
              <input id="cat-slug" className={`input ${fe.slug ? "invalid" : ""}`} value={editing.slug} placeholder="Để trống: tự tạo từ tên" onChange={(e) => setEditing({ ...editing, slug: e.target.value })} />
              {fe.slug && <span className="field-error">{fe.slug}</span>}
            </div>
            <div className="field">
              <label htmlFor="cat-parent">Danh mục cha</label>
              <select id="cat-parent" className="input" value={editing.parentId} onChange={(e) => setEditing({ ...editing, parentId: e.target.value })}>
                <option value="">(Không có: danh mục gốc)</option>
                {tree?.filter((r) => r.id !== editing.id).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </div>
          </form>
        )}
      </Modal>
    </>
  );
}
