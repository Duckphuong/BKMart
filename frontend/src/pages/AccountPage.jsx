import { Link } from "react-router-dom";
import { api } from "../api/client";
import { useFetch } from "../hooks/useFetch";
import { Loading, ErrorBox } from "../components/States";
import { formatDate } from "../utils/format";

const ROLE_LABEL = { BUYER: "Người mua", SELLER: "Người bán", ADMIN: "Quản trị viên" };

export default function AccountPage() {
  const { data: me, loading, error, reload } = useFetch(() => api.get("/auth/me"), []);

  return (
    <div className="container page" style={{ maxWidth: 720 }}>
      <h1 style={{ fontSize: 22 }}>Tài khoản của tôi</h1>
      <section className="card">
        {loading && <Loading />}
        {error && <ErrorBox error={error} onRetry={reload} />}
        {me && (
          <dl style={{ display: "grid", gridTemplateColumns: "160px 1fr", rowGap: 10, margin: 0 }}>
            <dt className="muted">Họ tên</dt><dd style={{ margin: 0 }}>{me.fullName}</dd>
            <dt className="muted">Email</dt><dd style={{ margin: 0 }}>{me.email}</dd>
            <dt className="muted">Số điện thoại</dt><dd style={{ margin: 0 }}>{me.phone || "—"}</dd>
            <dt className="muted">Vai trò</dt><dd style={{ margin: 0 }}><span className="badge badge-brand">{ROLE_LABEL[me.role]}</span></dd>
            <dt className="muted">Shop</dt><dd style={{ margin: 0 }}>{me.shop ? <Link to="/seller" style={{ color: "var(--brand)" }}>{me.shop.name}</Link> : "Chưa có"}</dd>
            <dt className="muted">Ngày tham gia</dt><dd style={{ margin: 0 }}>{formatDate(me.createdAt, { time: false })}</dd>
          </dl>
        )}
      </section>
    </div>
  );
}
