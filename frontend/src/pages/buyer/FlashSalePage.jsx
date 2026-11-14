// TV4 — F8 · Flash sale (Concurrency control)
// Đồng hồ đếm ngược theo giờ server, thanh "Đã bán x/y", mua 1 suất/người.
// Backend giữ suất bằng UPDATE ... WHERE sold < quantity trong 1 transaction (xem topics/04-concurrency).
import { useCallback, useMemo, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { api } from "../../api/client";
import { useAuth } from "../../auth/AuthContext";
import { useFetch } from "../../hooks/useFetch";
import { Loading, ErrorBox, EmptyState } from "../../components/States";
import Modal from "../../components/Modal";
import { useToast } from "../../components/Toast";
import Icon from "../../components/Icon";
import { Countdown, FlashSaleCard, serverOffsetOf } from "../../components/FlashSale";
import { formatVND, formatDate } from "../../utils/format";

const ADDRESS_KEY = "bkmart_last_address";
const readAddress = () => { try { return localStorage.getItem(ADDRESS_KEY) || ""; } catch { return ""; } };

export default function FlashSalePage() {
  const { user } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const { data, loading, error, reload } = useFetch(() => api.get("/flash-sales/current"), [user?.id]);
  const offset = useMemo(() => serverOffsetOf(data?.serverTime), [data?.serverTime]);
  const [buying, setBuying] = useState(null);   // đợt đang mở hộp thoại mua
  const [form, setForm] = useState({ receiverName: "", receiverPhone: "", shippingAddress: "" });
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);

  // onClose phải ổn định: Modal tự focus ô đầu tiên mỗi khi onClose đổi
  const closeBuy = useCallback(() => setBuying(null), []);

  const openBuy = (sale) => {
    if (!user) return navigate("/login", { state: { from: location.pathname } });
    setForm({ receiverName: user.fullName || "", receiverPhone: user.phone || "", shippingAddress: readAddress() });
    setFieldErrors({});
    setBuying(sale);
  };

  const submit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setFieldErrors({});
    try {
      const body = { ...form, receiverPhone: form.receiverPhone.trim() || undefined };
      const r = await api.post(`/flash-sales/${buying.flashSaleId}/buy`, body);
      try { localStorage.setItem(ADDRESS_KEY, form.shippingAddress); } catch { /* bỏ qua */ }
      toast.success(`Đặt thành công! Mã đơn #${r.orderId}`);
      setBuying(null);
    } catch (err) {
      if (Object.keys(err.fieldErrors).length) setFieldErrors(err.fieldErrors);
      else { toast.error(err.message); setBuying(null); }
    } finally {
      setSubmitting(false);
      reload();
    }
  };

  const buttonFor = (sale) => {
    if (sale.status === "UPCOMING") return <button className="btn btn-sm btn-block" disabled>Mở bán {formatDate(sale.startAt)}</button>;
    if (sale.purchased) return <button className="btn btn-sm btn-block" disabled>Bạn đã mua suất này</button>;
    if (sale.remaining <= 0) return <button className="btn btn-sm btn-block" disabled>Đã hết suất</button>;
    if (user && user.role !== "BUYER") return <button className="btn btn-sm btn-block" disabled>Chỉ dành cho người mua</button>;
    return <button className="btn btn-sm btn-accent btn-block" onClick={() => openBuy(sale)}>Mua ngay</button>;
  };

  const running = data?.running || [];
  const upcoming = data?.upcoming || [];
  const endsFirst = running.reduce((m, s) => (!m || new Date(s.endAt) < new Date(m) ? s.endAt : m), null);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  return (
    <div className="container page">
      <section className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div className="fs-head">
          <span className="flash-title" style={{ color: "var(--accent)", fontWeight: 800, fontSize: 22, fontStyle: "italic", display: "inline-flex", gap: 6, alignItems: "center" }}>
            <Icon name="bolt" filled /> FLASH SALE
          </span>
          {endsFirst && <Countdown to={endsFirst} offset={offset} onEnd={reload} label="Kết thúc sau" />}
          <span className="spacer" />
          <button className="btn btn-sm" onClick={reload}>Làm mới số suất</button>
        </div>

        {loading && !data && <Loading />}
        {error && <ErrorBox error={error} onRetry={reload} />}
        {data && !running.length && (
          <EmptyState title="Hiện không có đợt flash sale nào đang diễn ra"
            description={upcoming.length ? "Xem các đợt sắp mở bán bên dưới." : "Quay lại sau nhé!"}
            action={<Link to="/" className="btn btn-sm">Về trang chủ</Link>} />
        )}
        {running.length > 0 && (
          <div className="fs-grid">
            {running.map((s) => <FlashSaleCard key={s.flashSaleId} sale={s} action={buttonFor(s)} />)}
          </div>
        )}
      </section>

      {upcoming.length > 0 && (
        <section className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div className="row">
            <div className="card-title" style={{ marginBottom: 0 }}>Sắp mở bán</div>
            <span className="spacer" />
            <Countdown to={upcoming[0].startAt} offset={offset} onEnd={reload} label="Đợt tiếp theo sau" />
          </div>
          <div className="fs-grid">
            {upcoming.map((s) => <FlashSaleCard key={s.flashSaleId} sale={s} action={buttonFor(s)} />)}
          </div>
        </section>
      )}

      <Modal open={Boolean(buying)} title="Mua suất flash sale" onClose={closeBuy}
        footer={<>
          <button className="btn" type="button" onClick={() => setBuying(null)} disabled={submitting}>Hủy</button>
          <button className="btn btn-accent" type="submit" form="fs-buy-form" disabled={submitting}>{submitting ? "Đang giữ suất..." : `Đặt hàng ${buying ? formatVND(buying.salePrice) : ""}`}</button>
        </>}>
        {buying && (
          <form id="fs-buy-form" className="form" onSubmit={submit} noValidate>
            <p style={{ margin: 0 }}><strong>{buying.productName}</strong><br /><span className="muted">Mỗi tài khoản chỉ mua được 1 suất · Miễn phí vận chuyển · Còn {buying.remaining}/{buying.quantity} suất</span></p>
            <div className="field">
              <label htmlFor="fs-name">Người nhận</label>
              <input id="fs-name" className={`input ${fieldErrors.receiverName ? "invalid" : ""}`} value={form.receiverName} onChange={set("receiverName")} maxLength={100} />
              {fieldErrors.receiverName && <span className="field-error">{fieldErrors.receiverName}</span>}
            </div>
            <div className="field">
              <label htmlFor="fs-phone">Số điện thoại</label>
              <input id="fs-phone" className={`input ${fieldErrors.receiverPhone ? "invalid" : ""}`} value={form.receiverPhone} onChange={set("receiverPhone")} inputMode="tel" placeholder="Để trống = dùng SĐT tài khoản" />
              {fieldErrors.receiverPhone && <span className="field-error">{fieldErrors.receiverPhone}</span>}
            </div>
            <div className="field">
              <label htmlFor="fs-addr">Địa chỉ giao hàng</label>
              <input id="fs-addr" className={`input ${fieldErrors.shippingAddress ? "invalid" : ""}`} value={form.shippingAddress} onChange={set("shippingAddress")} maxLength={300} required />
              {fieldErrors.shippingAddress && <span className="field-error">{fieldErrors.shippingAddress}</span>}
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
