// TV4 — F9: thẻ số liệu và biểu đồ cột dùng chung cho dashboard seller/admin.
// Biểu đồ vẽ bằng SVG thuần (không thêm thư viện): đủ cho doanh thu theo tháng, có tooltip khi rê chuột.
//   <StatCard label="Doanh thu tháng" value={formatVND(x)} delta={12.5} />
//   <BarChart data={[{ label: "2026-10", value: 1200000, sub: "35 đơn" }]} format={formatVND} />
import { useState } from "react";
import "./Stats.css";

export function StatGrid({ children }) {
  return <div className="stat-grid">{children}</div>;
}

/** delta: % thay đổi so với kỳ trước (null = không hiển thị) */
export function StatCard({ label, value, hint, delta, tone }) {
  return (
    <div className={`stat-card ${tone ? `stat-${tone}` : ""}`}>
      <span className="stat-label">{label}</span>
      <strong className="stat-value">{value}</strong>
      {(hint || delta != null) && (
        <span className="stat-hint">
          {delta != null && Number.isFinite(delta) && (
            <span className={delta >= 0 ? "stat-up" : "stat-down"}>{delta >= 0 ? "▲" : "▼"} {Math.abs(delta).toFixed(1)}%</span>
          )}
          {hint && <span className="muted"> {hint}</span>}
        </span>
      )}
    </div>
  );
}

/** % thay đổi; kỳ trước = 0 thì không so được */
export const pctChange = (cur, prev) => (prev > 0 ? ((cur - prev) / prev) * 100 : null);

/** Rút gọn số tiền cho trục: 1.250.000 -> 1,3tr; 2.000.000.000 -> 2tỷ */
export function shortVND(n) {
  n = Number(n) || 0;
  if (n >= 1e9) return `${(n / 1e9).toFixed(n >= 1e10 ? 0 : 1).replace(".", ",")}tỷ`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1).replace(".", ",")}tr`;
  if (n >= 1e3) return `${Math.round(n / 1e3)}k`;
  return String(n);
}

function niceMax(v) {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  const f = v / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
}

export function BarChart({ data, format = String, axisFormat = shortVND, height = 240, ariaLabel = "Biểu đồ" }) {
  const [hover, setHover] = useState(null);
  const W = 720, H = height, padL = 52, padR = 12, padT = 14, padB = 30;
  const max = niceMax(Math.max(0, ...data.map((d) => d.value)));
  const innerW = W - padL - padR, innerH = H - padT - padB;
  const slot = innerW / Math.max(1, data.length);
  const barW = Math.min(44, slot * 0.62);
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => t * max);
  const y = (v) => padT + innerH - (v / max) * innerH;
  const active = hover != null ? data[hover] : null;

  return (
    <div className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={ariaLabel} onMouseLeave={() => setHover(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={padL} x2={W - padR} y1={y(t)} y2={y(t)} className="chart-grid" />
            <text x={padL - 8} y={y(t)} className="chart-axis" textAnchor="end" dominantBaseline="middle">{axisFormat(t)}</text>
          </g>
        ))}
        {data.map((d, i) => {
          const cx = padL + slot * i + slot / 2;
          const h = Math.max(d.value > 0 ? 2 : 0, innerH - (y(d.value) - padT));
          return (
            <g key={d.label} onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} tabIndex={0}>
              <rect x={padL + slot * i} y={padT} width={slot} height={innerH} fill="transparent" />
              <rect x={cx - barW / 2} y={padT + innerH - h} width={barW} height={h} rx={3}
                className={`chart-bar ${hover === i ? "is-active" : ""}`} />
              {(data.length <= 12 || i % 2 === 0) && (
                <text x={cx} y={H - 10} className="chart-axis" textAnchor="middle">{d.shortLabel ?? d.label}</text>
              )}
            </g>
          );
        })}
      </svg>
      <div className="chart-tip" aria-live="polite">
        {active ? (<><strong>{active.label}</strong>: {format(active.value)}{active.sub && <span className="muted"> · {active.sub}</span>}</>)
          : <span className="muted">Rê chuột vào cột để xem chi tiết</span>}
      </div>
    </div>
  );
}

/** Thanh ngang đơn giản cho phân bố (vd đơn theo trạng thái) */
export function HBars({ items, format = String }) {
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <div className="hbars">
      {items.map((i) => (
        <div key={i.label} className="hbar">
          <span className="hbar-label">{i.label}</span>
          <span className="hbar-track"><span className={`hbar-fill ${i.tone ? `hbar-${i.tone}` : ""}`} style={{ width: `${(i.value / max) * 100}%` }} /></span>
          <span className="hbar-value">{format(i.value)}</span>
        </div>
      ))}
    </div>
  );
}
