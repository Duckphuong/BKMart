import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import "./AuthPages.css";

// Tài khoản có sẵn trong dữ liệu seed, bấm để điền nhanh khi demo
const DEMO_ACCOUNTS = [
  { label: "Người mua", email: "buyer1@bkmart.vn" },
  { label: "Người bán", email: "seller1@bkmart.vn" },
  { label: "Admin", email: "admin@bkmart.vn" },
];
const HOME_BY_ROLE = { BUYER: "/", SELLER: "/seller", ADMIN: "/admin" };

export default function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [form, setForm] = useState({ email: "", password: "" });
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const user = await login(form.email, form.password);
      navigate(location.state?.from || HOME_BY_ROLE[user.role], { replace: true });
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-wrap">
      <form className="card auth-card form" onSubmit={submit} noValidate>
        <h1>Đăng nhập</h1>
        {error && <div className="auth-error" role="alert">{error.message}</div>}
        <div className="field">
          <label htmlFor="login-email">Email</label>
          <input id="login-email" className={`input ${error?.fieldErrors.email ? "invalid" : ""}`} type="email" autoComplete="email"
            value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required />
          {error?.fieldErrors.email && <span className="field-error">{error.fieldErrors.email}</span>}
        </div>
        <div className="field">
          <label htmlFor="login-password">Mật khẩu</label>
          <input id="login-password" className="input" type="password" autoComplete="current-password"
            value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required />
        </div>
        <button className="btn btn-primary btn-block" disabled={submitting}>{submitting ? "Đang đăng nhập..." : "Đăng nhập"}</button>
        <div className="muted auth-switch">Chưa có tài khoản? <Link to="/register">Đăng ký</Link></div>

        <div className="demo-accounts">
          <span className="muted">Tài khoản demo (mật khẩu 123456):</span>
          <div className="row">
            {DEMO_ACCOUNTS.map((a) => (
              <button key={a.email} type="button" className="btn btn-sm" onClick={() => setForm({ email: a.email, password: "123456" })}>{a.label}</button>
            ))}
          </div>
        </div>
      </form>
    </div>
  );
}
