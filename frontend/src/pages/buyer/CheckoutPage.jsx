import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { api } from "../../api/client";
import { useAuth } from "../../auth/AuthContext";
import { EmptyState, ErrorBox, Loading } from "../../components/States";
import { useToast } from "../../components/Toast";
import { useFetch } from "../../hooks/useFetch";
import { formatVND } from "../../utils/format";
import "../../components/Orders.css";

// Retain the exact submitted body across a refresh or lost response. Replaying
// requestId asks Oracle for the original result instead of creating more orders.
function readAttempt(key) {
  try { return JSON.parse(sessionStorage.getItem(key) || "null"); }
  catch { return null; }
}

function persistAttempt(key, attempt, completedRequestId) {
  try {
    if (attempt) sessionStorage.setItem(key, JSON.stringify(attempt));
    else if (readAttempt(key)?.requestId === completedRequestId) sessionStorage.removeItem(key);
  } catch { /* In-memory state still protects retries in this mounted page. */ }
}

function voucherDiscount(voucher, subtotal) {
  if (!voucher || subtotal < voucher.minOrderValue) return 0;
  let amount = voucher.discountType === "PERCENT"
    ? Number(BigInt(subtotal) * BigInt(voucher.discountValue) / 100n)
    : voucher.discountValue;
  if (voucher.maxDiscount != null) amount = Math.min(amount, voucher.maxDiscount);
  return Math.min(subtotal, amount);
}

function ShopVoucher({ shop, disabled, value, onChange }) {
  const { data, loading, error, reload } = useFetch(
    () => api.get("/vouchers/available", { shopId: shop.shopId, subtotal: shop.subtotal }),
    [shop.shopId, shop.subtotal],
  );
  return (
    <div className="field checkout-voucher">
      <label htmlFor={`voucher-${shop.shopId}`}>Mã giảm giá cho {shop.shopName}</label>
      <select id={`voucher-${shop.shopId}`} className="input" disabled={disabled || loading || Boolean(error)} value={value?.code || ""}
        onChange={(event) => onChange(data?.items.find((voucher) => voucher.code === event.target.value) || null)}>
        <option value="">Không dùng mã giảm giá</option>
        {(data?.items || []).map((voucher) => (
          <option key={voucher.voucherId} value={voucher.code}>
            {voucher.code} · Giảm {voucher.discountType === "PERCENT" ? `${voucher.discountValue}%` : formatVND(voucher.discountValue)}
            {voucher.maxDiscount != null ? ` (tối đa ${formatVND(voucher.maxDiscount)})` : ""}
          </option>
        ))}
      </select>
      {loading && <span className="muted">Đang tải mã giảm giá...</span>}
      {error && <ErrorBox error={error} onRetry={reload} />}
      {!loading && !error && !data?.items.length && <span className="muted">Chưa có mã phù hợp với đơn này.</span>}
    </div>
  );
}

export default function CheckoutPage() {
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const toast = useToast();
  const attemptKey = `bkmart:checkout:${user.id}`;
  const mounted = useRef(false);
  const activeUserId = useRef(user.id);
  activeUserId.current = user.id;
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const canUpdateUi = () => mounted.current && activeUserId.current === user.id;
  const attemptRef = useRef(readAttempt(attemptKey));
  const [attempt, setAttempt] = useState(attemptRef.current);
  const [form, setForm] = useState(() => ({
    receiverName: attemptRef.current?.receiverName || user.fullName || "",
    receiverPhone: attemptRef.current?.receiverPhone || user.phone || "",
    shippingAddress: attemptRef.current?.shippingAddress || "",
    note: attemptRef.current?.note || "",
    paymentMethod: attemptRef.current?.paymentMethod || "COD",
  }));
  const [vouchers, setVouchers] = useState({});
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [submitError, setSubmitError] = useState(null);
  const { data: cart, loading, error, reload } = useFetch(() => api.get("/cart"), []);
  const requestedIds = location.state?.productIds;
  const shops = (cart?.shops || []).map((shop) => {
    const items = shop.items.filter((item) => item.selected && (!requestedIds || requestedIds.includes(item.productId)));
    return { ...shop, items, subtotal: items.reduce((sum, item) => sum + item.price * item.quantity, 0) };
  }).filter((shop) => shop.items.length);
  const items = shops.flatMap((shop) => shop.items);
  const unavailable = items.some((item) => !item.available || item.quantity > item.stock);
  const missing = Boolean(requestedIds && requestedIds.some((id) => !items.some((item) => item.productId === id)));
  const subtotal = shops.reduce((sum, shop) => sum + shop.subtotal, 0);
  const discount = shops.reduce((sum, shop) => sum + voucherDiscount(vouchers[shop.shopId], shop.subtotal), 0);

  const remember = (next, completedRequestId) => {
    // An old response may finish after another checkout has saved a newer key.
    persistAttempt(attemptKey, next, completedRequestId);
    if (canUpdateUi() && (next || attemptRef.current?.requestId === completedRequestId)) {
      attemptRef.current = next;
      setAttempt(next);
    }
  };

  const submit = async (event) => {
    event.preventDefault();
    if (busyRef.current || (!attemptRef.current && (!items.length || unavailable || missing))) return;
    busyRef.current = true;
    setBusy(true);
    setSubmitError(null);
    let body = attemptRef.current;
    try {
      if (!body) {
        body = {
          ...form,
          receiverName: form.receiverName.trim(),
          receiverPhone: form.receiverPhone.trim(),
          shippingAddress: form.shippingAddress.trim(),
          requestId: crypto.randomUUID(),
          productIds: items.map((item) => item.productId),
          vouchers: Object.entries(vouchers).filter(([, voucher]) => voucher).map(([shopId, voucher]) => ({ shopId: Number(shopId), code: voucher.code })),
        };
        remember(body);
      }
      const result = await api.post("/orders/checkout", body);
      remember(null, body.requestId);
      if (!canUpdateUi()) return;
      window.dispatchEvent(new Event("bkmart:cart-updated"));
      toast.success(`Đặt hàng thành công: ${result.orders.length} đơn hàng.`);
      navigate("/orders", { replace: true, state: { checkoutId: result.checkoutId, cartCleanupPending: result.cartCleanupPending } });
    } catch (err) {
      // A network/server error may arrive after COMMIT. Keep the same body/key
      // and lock editing until the buyer resolves that original attempt.
      if (body && err.status >= 400 && err.status < 500 && ![401, 403, 408, 429].includes(err.status)) remember(null, body.requestId);
      if (canUpdateUi()) {
        setSubmitError(err);
        toast.error(err.message);
      }
    } finally {
      busyRef.current = false;
      if (canUpdateUi()) setBusy(false);
    }
  };

  return (
    <div className="container page checkout-page">
      <div className="row"><h1>Thanh toán</h1><span className="spacer" /><Link to="/cart" className="btn btn-sm">Về giỏ hàng</Link></div>
      {attempt && (
        <div className="order-notice" role="status">
          Có yêu cầu đặt hàng đang chờ xác nhận kết quả. Bấm “Kiểm tra yêu cầu đặt hàng” để nhận lại kết quả của yêu cầu đó.
          Thông tin nhận hàng được giữ nguyên trong lúc kiểm tra.
        </div>
      )}
      {loading && <Loading text="Đang kiểm tra giỏ hàng..." />}
      {error && <ErrorBox error={error} onRetry={reload} />}
      {!loading && !error && !items.length && !attempt && (
        <EmptyState title="Chưa chọn sản phẩm để thanh toán" action={<Link className="btn btn-primary" to="/cart">Chọn sản phẩm trong giỏ</Link>} />
      )}
      {(items.length > 0 || attempt) && (
        <form className="checkout-grid" onSubmit={submit}>
          <div className="order-stack">
            <section className="card">
              <h2 className="card-title">Thông tin nhận hàng</h2>
              <fieldset className="order-fieldset form" disabled={busy || Boolean(attempt)}>
                {[["receiverName", "Họ tên người nhận", 100, "name"], ["receiverPhone", "Số điện thoại", 15, "tel"], ["shippingAddress", "Địa chỉ nhận hàng", 300, "street-address"]].map(([name, label, maxLength, autoComplete]) => (
                  <div className="field" key={name}>
                    <label htmlFor={name}>{label}</label>
                    <input id={name} className={`input ${submitError?.fieldErrors?.[name] ? "invalid" : ""}`} required maxLength={maxLength}
                      autoComplete={autoComplete} type={name === "receiverPhone" ? "tel" : "text"} value={form[name]}
                      onChange={(event) => setForm((current) => ({ ...current, [name]: event.target.value }))} />
                    {submitError?.fieldErrors?.[name] && <span className="field-error">{submitError.fieldErrors[name]}</span>}
                  </div>
                ))}
                <div className="field">
                  <label htmlFor="checkout-note">Ghi chú</label>
                  <textarea id="checkout-note" className="input" rows={2} maxLength={500} value={form.note} onChange={(event) => setForm((current) => ({ ...current, note: event.target.value }))} />
                </div>
                <div className="field">
                  <label htmlFor="payment-method">Phương thức thanh toán</label>
                  <select id="payment-method" className="input" value={form.paymentMethod} onChange={(event) => setForm((current) => ({ ...current, paymentMethod: event.target.value }))}>
                    <option value="COD">Thanh toán khi nhận hàng (COD)</option>
                    <option value="BANK">Chuyển khoản ngân hàng</option>
                    <option value="EWALLET">Ví điện tử</option>
                  </select>
                  {form.paymentMethod !== "COD" && <span className="muted">Đơn sẽ ở trạng thái chờ thanh toán. Bản demo chưa kết nối cổng thanh toán.</span>}
                </div>
              </fieldset>
            </section>
            {!attempt && shops.map((shop) => (
              <section className="card" key={shop.shopId}>
                <h2 className="card-title">{shop.shopName}</h2>
                <div className="order-lines">
                  {shop.items.map((item) => (
                    <div className="order-line" key={item.productId}>
                      <div><Link to={`/products/${item.productId}`}>{item.name}</Link><div className="muted">{formatVND(item.price)} × {item.quantity}</div>
                        {!item.available && <div className="field-error">{item.unavailableReason || "Sản phẩm không còn khả dụng"}</div>}
                      </div>
                      <strong>{formatVND(item.price * item.quantity)}</strong>
                    </div>
                  ))}
                </div>
                <ShopVoucher shop={shop} value={vouchers[shop.shopId]} disabled={busy || Boolean(attempt)} onChange={(voucher) => setVouchers((current) => ({ ...current, [shop.shopId]: voucher }))} />
                <div className="order-line"><span>Thành tiền dự kiến</span><strong>{formatVND(shop.subtotal - voucherDiscount(vouchers[shop.shopId], shop.subtotal))}</strong></div>
              </section>
            ))}
          </div>
          <aside className="card checkout-summary order-stack">
            <h2 className="card-title">Xác nhận đặt hàng</h2>
            {!attempt && <>
              <div className="order-line"><span>Tạm tính</span><span>{formatVND(subtotal)}</span></div>
              <div className="order-line"><span>Giảm giá dự kiến</span><span>−{formatVND(discount)}</span></div>
              <div className="order-line"><span>Phí vận chuyển</span><span>{formatVND(0)}</span></div>
              <div className="order-line"><strong>Tổng dự kiến</strong><strong className="price">{formatVND(subtotal - discount)}</strong></div>
              <p className="muted">Mỗi shop tạo một đơn riêng ({shops.length} đơn). Giá và mã giảm giá được kiểm tra lại khi đặt.</p>
            </>}
            {attempt && <p className="muted">Yêu cầu của {attempt.receiverName}, nhận tại {attempt.shippingAddress}. Kết quả sẽ được hiển thị trong Đơn mua.</p>}
            {(unavailable || missing) && !attempt && <div className="field-error" role="alert">Giỏ hàng đã thay đổi hoặc có món không đủ tồn kho. Về giỏ hàng để cập nhật trước khi đặt.</div>}
            {submitError && <ErrorBox error={submitError} />}
            <button className="btn btn-accent btn-block" type="submit" disabled={busy || (!attempt && (loading || Boolean(error) || unavailable || missing || !items.length))}>
              {busy ? "Đang xử lý..." : attempt ? "Kiểm tra yêu cầu đặt hàng" : "Đặt hàng"}
            </button>
          </aside>
        </form>
      )}
    </div>
  );
}
