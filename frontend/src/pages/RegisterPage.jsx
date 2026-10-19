import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { useToast } from "../components/Toast";
import "./AuthPages.css";

const FIELDS = [
  { name: "fullName", label: "Họ và tên", type: "text", autoComplete: "name" },
  { name: "email", label: "Email", type: "email", autoComplete: "email" },
  { name: "phone", label: "Số điện thoại (không bắt buộc)", type: "tel", autoComplete: "tel" },
  { name: "password", label: "Mật khẩu (tối thiểu 6 ký tự)", type: "password", autoComplete: "new-password" },
];

export default function RegisterPage() {
  const { register } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [form, setForm] = useState({ fullName: "", email: "", phone: "", password: "" });
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const body = { ...form, phone: form.phone || undefined };
      await register(body);
      toast.success("Đăng ký thành công. Chào mừng bạn đến BKMart!");
      navigate("/");
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-wrap">
      <form className="card auth-card form" onSubmit={submit} noValidate>
        <h1>Đăng ký</h1>
        {error && !error.details.length && <div className="auth-error" role="alert">{error.message}</div>}
        {FIELDS.map((f) => (
          <div className="field" key={f.name}>
            <label htmlFor={`reg-${f.name}`}>{f.label}</label>
            <input id={`reg-${f.name}`} className={`input ${error?.fieldErrors[f.name] ? "invalid" : ""}`} type={f.type} autoComplete={f.autoComplete}
              value={form[f.name]} onChange={(e) => setForm({ ...form, [f.name]: e.target.value })} />
            {error?.fieldErrors[f.name] && <span className="field-error">{error.fieldErrors[f.name]}</span>}
          </div>
        ))}
        <button className="btn btn-primary btn-block" disabled={submitting}>{submitting ? "Đang tạo tài khoản..." : "Đăng ký"}</button>
        <div className="muted auth-switch">Đã có tài khoản? <Link to="/login">Đăng nhập</Link></div>
      </form>
    </div>
  );
}
