// TV4 — F8: thành phần dùng chung cho flash sale (trang chủ, trang Flash Sale).
//   <Countdown to={endAt} offset={serverOffset} onEnd={reload} />
//   <SoldBar sold={3} quantity={10} />
//   <FlashSaleCard sale={...} offset={...} action={<button/>} />
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { formatVND, discountPercent } from "../utils/format";
import "./FlashSale.css";

/** Lệch giờ giữa máy người dùng và server (ms): đếm ngược theo giờ server, không theo giờ máy */
export const serverOffsetOf = (serverTime) => (serverTime ? new Date(serverTime).getTime() - Date.now() : 0);

export function useNow(offset = 0, intervalMs = 1000) {
  const [now, setNow] = useState(() => Date.now() + offset);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now() + offset), intervalMs);
    return () => clearInterval(t);
  }, [offset, intervalMs]);
  return now;
}

const pad = (n) => String(n).padStart(2, "0");

export function Countdown({ to, offset = 0, onEnd, label }) {
  const now = useNow(offset);
  const left = Math.max(0, new Date(to).getTime() - now);
  useEffect(() => {
    if (left === 0 && onEnd) onEnd();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [left === 0]);
  const s = Math.floor(left / 1000);
  const days = Math.floor(s / 86400);
  const parts = [Math.floor((s % 86400) / 3600), Math.floor((s % 3600) / 60), s % 60];
  return (
    <span className="countdown" aria-label={`${label || "Còn"} ${days ? `${days} ngày ` : ""}${parts.join(":")}`}>
      {label && <span className="countdown-label">{label}</span>}
      {days > 0 && <span className="countdown-box">{days}d</span>}
      {parts.map((p, i) => <span key={i} className="countdown-box">{pad(p)}</span>)}
    </span>
  );
}

export function SoldBar({ sold, quantity, upcoming = false }) {
  const pct = quantity ? Math.min(100, Math.round((sold / quantity) * 100)) : 0;
  const soldOut = sold >= quantity;
  const text = upcoming ? `${quantity} suất` : soldOut ? "Đã bán hết" : sold === 0 ? "Vừa mở bán" : `Đã bán ${sold}/${quantity}`;
  return (
    <div className="soldbar" role="progressbar" aria-valuemin={0} aria-valuemax={quantity} aria-valuenow={sold} aria-label={text}>
      <div className="soldbar-fill" style={{ width: `${Math.max(pct, soldOut ? 100 : 6)}%` }} />
      <span className="soldbar-text">{text}</span>
    </div>
  );
}

export function FlashSaleCard({ sale, action, compact = false }) {
  const off = discountPercent(sale.originalPrice, sale.salePrice);
  return (
    <div className={`fs-card ${compact ? "fs-card-compact" : ""}`}>
      <Link to={`/products/${sale.productId}`} className="fs-thumb">
        {sale.thumbnailUrl && <img src={sale.thumbnailUrl} alt="" loading="lazy" />}
        {off > 0 && <span className="fs-off">-{off}%</span>}
      </Link>
      <div className="fs-body">
        <Link to={`/products/${sale.productId}`} className="fs-name" title={sale.productName}>{sale.productName}</Link>
        {!compact && <div className="muted fs-shop">{sale.shopName}</div>}
        <div className="fs-prices">
          <span className="price">{formatVND(sale.salePrice)}</span>
          <s className="muted">{formatVND(sale.originalPrice)}</s>
        </div>
        <SoldBar sold={sale.sold} quantity={sale.quantity} upcoming={sale.status === "UPCOMING"} />
        {action}
      </div>
    </div>
  );
}
