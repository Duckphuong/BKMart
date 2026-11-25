import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { api } from "../api/client";
import { useFetch } from "../hooks/useFetch";
import { EmptyState, ErrorBox, Loading } from "./States";
import Modal, { useConfirm } from "./Modal";
import Pagination from "./Pagination";
import { useToast } from "./Toast";
import { formatDate, formatVND, ORDER_STATUS } from "../utils/format";
import "./Orders.css";

const NEXT_STATUS = { PENDING: "CONFIRMED", CONFIRMED: "SHIPPING", SHIPPING: "DELIVERED" };
const NEXT_LABEL = { CONFIRMED: "Xác nhận đơn", SHIPPING: "Bắt đầu giao hàng", DELIVERED: "Xác nhận đã giao" };
const PAYMENT_LABEL = { COD: "Thanh toán khi nhận hàng", BANK: "Chuyển khoản", EWALLET: "Ví điện tử" };
const PAYMENT_STATUS = { PENDING: "Chờ thanh toán", PAID: "Đã thanh toán", FAILED: "Đã dừng thanh toán", REFUNDED: "Đã hoàn tiền" };

function StatusBadge({ status }) {
  const info = ORDER_STATUS[status] || { label: status, tone: "" };
  return <span className={`badge badge-${info.tone}`}>{info.label}</span>;
}

function OrderLines({ order, review = false }) {
  return (
    <div className="order-lines">
      {(order.items || []).map((item) => (
        <div className="order-line" key={item.productId}>
          <div>
            <Link to={`/products/${item.productId}`}>{item.productName}</Link>
            <div className="muted">{formatVND(item.unitPrice)} × {item.quantity}</div>
            {review && <Link className="btn btn-sm btn-outline" to={`/products/${item.productId}`}>Đánh giá sản phẩm</Link>}
          </div>
          <strong>{formatVND(item.unitPrice * item.quantity)}</strong>
        </div>
      ))}
    </div>
  );
}

function OrderDetails({ order }) {
  return (
    <>
      <div className="row"><StatusBadge status={order.status} /><span className="muted">{formatDate(order.createdAt)}</span></div>
      <div className="order-details">
        <div><strong>Người nhận</strong><p>{order.receiverName} · {order.receiverPhone}</p><p>{order.shippingAddress}</p></div>
        <div><strong>Thanh toán</strong><p>{PAYMENT_LABEL[order.paymentMethod] || order.paymentMethod}</p><p>{PAYMENT_STATUS[order.paymentStatus] || order.paymentStatus}</p></div>
      </div>
      {order.note && <p className="order-note"><strong>Ghi chú: </strong>{order.note}</p>}
      <OrderLines order={order} />
      <div className="order-line"><span>Tạm tính</span><span>{formatVND(order.subtotal)}</span></div>
      <div className="order-line"><span>Giảm giá{order.voucherCode ? ` (${order.voucherCode})` : ""}</span><span>−{formatVND(order.discount)}</span></div>
      <div className="order-line"><span>Vận chuyển</span><span>{formatVND(order.shippingFee)}</span></div>
      <div className="order-line"><strong>Tổng cộng</strong><strong className="price">{formatVND(order.total)}</strong></div>
    </>
  );
}

export default function OrderList({ seller = false }) {
  const location = useLocation();
  const toast = useToast();
  const confirm = useConfirm();
  const [filters, setFilters] = useState({ status: "", from: "", to: "", page: 1 });
  const [dates, setDates] = useState({ from: "", to: "" });
  const [dateError, setDateError] = useState("");
  const [busy, setBusy] = useState(null);
  const busyRef = useRef(false);
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const detailSequence = useRef(0);
  const endpoint = seller ? "/seller/orders" : "/orders";
  const { data, loading, error, reload } = useFetch(() => api.get(endpoint, { ...filters, pageSize: 10 }), [endpoint, filters]);

  // Cancelling the last matching row can remove the current final page.
  useEffect(() => {
    if (!loading && !error && data && filters.page > Math.max(1, data.totalPages)) {
      setFilters((current) => ({ ...current, page: Math.max(1, data.totalPages) }));
    }
  }, [data, loading, error, filters.page]);

  const mutate = async (order, nextStatus) => {
    if (busyRef.current) return;
    busyRef.current = true;
    try {
      const ok = await confirm({
        title: seller ? `${NEXT_LABEL[nextStatus]}?` : "Hủy đơn hàng?",
        message: seller ? `Chuyển đơn #${order.orderId} sang “${ORDER_STATUS[nextStatus].label}”.` : `Hủy đơn #${order.orderId}. Sản phẩm và lượt dùng mã giảm giá của đơn này sẽ được hoàn lại.`,
        confirmText: seller ? NEXT_LABEL[nextStatus] : "Hủy đơn", danger: !seller,
      });
      if (!ok) return;
      setBusy(order.orderId);
      if (seller) await api.patch(`/seller/orders/${order.orderId}/status`, { status: nextStatus });
      else await api.post(`/orders/${order.orderId}/cancel`);
      toast.success(seller ? "Đã cập nhật trạng thái đơn hàng" : "Đã hủy đơn và hoàn tồn kho, lượt dùng mã giảm giá");
      reload();
    } catch (err) {
      toast.error(err.message);
      reload();
    } finally {
      busyRef.current = false;
      setBusy(null);
    }
  };

  const showDetails = async (order) => {
    const sequence = ++detailSequence.current;
    setDetail(order);
    setDetailError(null);
    setDetailOpen(true);
    if (seller) return;
    setDetailLoading(true);
    try {
      const result = await api.get(`/orders/${order.orderId}`);
      if (sequence === detailSequence.current) setDetail(result);
    } catch (err) {
      if (sequence === detailSequence.current) setDetailError(err);
    } finally {
      if (sequence === detailSequence.current) setDetailLoading(false);
    }
  };

  const filterDates = (event) => {
    event.preventDefault();
    if (dates.from && dates.to && dates.from > dates.to) {
      setDateError("Ngày kết thúc phải bằng hoặc sau ngày bắt đầu.");
      return;
    }
    setDateError("");
    setFilters((current) => ({ ...current, ...dates, page: 1 }));
  };

  return (
    <div className={seller ? "order-stack" : "container page"}>
      <div className="row"><h1 style={seller ? { fontSize: 22 } : undefined}>{seller ? "Đơn hàng của shop" : "Đơn mua"}</h1><span className="spacer" /><button className="btn btn-sm" disabled={loading || busy !== null} onClick={reload}>Làm mới</button></div>
      {!seller && location.state?.cartCleanupPending && <div className="order-notice" role="status">Đơn hàng đã được tạo. Giỏ hàng đang chờ đồng bộ; hãy kiểm tra Đơn mua trước khi đặt lại cùng sản phẩm.</div>}
      <section className="card order-stack" aria-label="Bộ lọc đơn hàng">
        <div className="row orders-tabs" role="group" aria-label="Lọc trạng thái đơn hàng">
          {[["", { label: "Tất cả" }], ...Object.entries(ORDER_STATUS)].map(([status, info]) => (
            <button className={`btn btn-sm ${filters.status === status ? "btn-primary" : ""}`} type="button" key={status}
              aria-pressed={filters.status === status} onClick={() => setFilters((current) => ({ ...current, status, page: 1 }))}>{info.label}</button>
          ))}
        </div>
        <form className="orders-filters" onSubmit={filterDates}>
          <div className="field"><label htmlFor="orders-from">Từ ngày</label><input className="input" id="orders-from" type="date" value={dates.from} onChange={(event) => setDates((current) => ({ ...current, from: event.target.value }))} /></div>
          <div className="field"><label htmlFor="orders-to">Đến ngày</label><input className="input" id="orders-to" type="date" min={dates.from || undefined} value={dates.to} onChange={(event) => setDates((current) => ({ ...current, to: event.target.value }))} /></div>
          <button className="btn" type="submit">Lọc ngày</button>
          <button className="btn" type="button" onClick={() => { setDates({ from: "", to: "" }); setFilters({ status: "", from: "", to: "", page: 1 }); setDateError(""); }}>Xóa bộ lọc</button>
        </form>
        {dateError && <span className="field-error" role="alert">{dateError}</span>}
      </section>
      {loading && <Loading text="Đang tải đơn hàng..." />}
      {error && <ErrorBox error={error} onRetry={reload} />}
      {!loading && !error && data && !data.items.length && <EmptyState title="Chưa có đơn hàng phù hợp" description="Thử thay đổi trạng thái hoặc khoảng ngày."
        action={!seller && <Link className="btn btn-primary" to="/">Tiếp tục mua sắm</Link>} />}
      {!loading && !error && data?.items.map((order) => (
        <article className="card order-card" key={order.orderId} aria-label={`Đơn hàng ${order.orderId}`}>
          <div className="order-card-head"><strong>#{order.orderId} · {seller ? order.buyerName : order.shopName}</strong><span className="muted">{formatDate(order.createdAt)}</span><span className="spacer" /><StatusBadge status={order.status} /></div>
          <div className="order-card-body"><OrderLines order={order} review={!seller && order.status === "DELIVERED"} />{seller && <p className="muted">{order.receiverName} · {order.receiverPhone} · {order.shippingAddress}</p>}</div>
          <div className="row order-card-foot">
            <span>Tổng: <strong className="price">{formatVND(order.total)}</strong></span>
            <span className="muted">{PAYMENT_LABEL[order.paymentMethod]} · {PAYMENT_STATUS[order.paymentStatus]}</span>
            <span className="spacer" />
            <button className="btn btn-sm" type="button" onClick={() => showDetails(order)}>Chi tiết</button>
            {!seller && order.status === "PENDING" && <button className="btn btn-sm btn-danger" disabled={busy !== null} onClick={() => mutate(order)}>Hủy đơn</button>}
            {seller && NEXT_STATUS[order.status] && <button className="btn btn-sm btn-primary" disabled={busy !== null} onClick={() => mutate(order, NEXT_STATUS[order.status])}>{busy === order.orderId ? "Đang lưu..." : NEXT_LABEL[NEXT_STATUS[order.status]]}</button>}
          </div>
        </article>
      ))}
      {!loading && !error && data && <>
        <span className="muted">{data.total} đơn hàng</span>
        <Pagination page={data.page} totalPages={data.totalPages} onChange={(page) => setFilters((current) => ({ ...current, page }))} />
      </>}
      <Modal open={detailOpen} title={`Chi tiết đơn #${detail?.orderId || ""}`} width={680} onClose={() => { detailSequence.current += 1; setDetailOpen(false); setDetailLoading(false); }}>
        {detailLoading ? <Loading /> : detailError ? <ErrorBox error={detailError} onRetry={() => showDetails(detail)} /> : detail && <OrderDetails order={detail} />}
      </Modal>
    </div>
  );
}
