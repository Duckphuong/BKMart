// TV1 — F2 · Mở shop: tạo SHOPS + đổi role BUYER -> SELLER (1 transaction ở backend), nhận token mới
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../../api/client";
import { useAuth } from "../../auth/AuthContext";
import { useToast } from "../../components/Toast";
import Icon from "../../components/Icon";

export default function SellerRegisterPage() {
  const { applySession } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [form, setForm] = useState({ name: "", description: "", address: "" });
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const fe = error?.fieldErrors || {};

  const submit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const session = await api.post("/shops", form);
      applySession(session);
      toast.success(`Đã mở shop "${session.user.shop.name}"`);
      navigate("/seller/products");
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="container page" style={{ maxWidth: 640 }}>
      <div className="row">
        <Icon name="store" size={28} />
        <h1 style={{ fontSize: 22 }}>Đăng ký bán hàng trên BKMart</h1>
      </div>
      <p className="muted" style={{ margin: 0 }}>Sau khi mở shop, tài khoản chuyển thành người bán và vào được Kênh người bán để đăng sản phẩm.</p>
      <form className="card form" onSubmit={submit} noValidate>
        {error && !error.details.length && <div className="auth-error" role="alert" style={{ background: "var(--danger-soft)", color: "var(--danger)", padding: "8px 12px", borderRadius: 6 }}>{error.message}</div>}
        <div className="field">
          <label htmlFor="shop-name">Tên shop *</label>
          <input id="shop-name" className={`input ${fe.name ? "invalid" : ""}`} value={form.name} maxLength={100}
            onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Vd: Tiệm Công Nghệ Bách Khoa" />
          {fe.name ? <span className="field-error">{fe.name}</span> : <span className="muted" style={{ fontSize: 12.5 }}>Tên shop là duy nhất trên toàn sàn.</span>}
        </div>
        <div className="field">
          <label htmlFor="shop-desc">Giới thiệu</label>
          <textarea id="shop-desc" className="input" rows={3} maxLength={1000} value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Shop chuyên bán..." />
        </div>
        <div className="field">
          <label htmlFor="shop-address">Địa chỉ lấy hàng</label>
          <input id="shop-address" className="input" maxLength={255} value={form.address}
            onChange={(e) => setForm({ ...form, address: e.target.value })} placeholder="Số nhà, đường, quận, tỉnh/thành" />
        </div>
        <button className="btn btn-primary" disabled={submitting}>{submitting ? "Đang tạo shop..." : "Mở shop"}</button>
      </form>
    </div>
  );
}
