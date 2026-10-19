// <Breadcrumb items={[{ label: "Trang chủ", to: "/" }, { label: "Laptop" }]} />
import { Link } from "react-router-dom";
import Icon from "./Icon";

export default function Breadcrumb({ items }) {
  return (
    <nav className="row muted" style={{ gap: 4, fontSize: 13 }} aria-label="Breadcrumb">
      {items.map((it, i) => (
        <span key={i} className="row" style={{ gap: 4 }}>
          {i > 0 && <Icon name="chevronRight" size={13} />}
          {it.to ? <Link to={it.to} style={{ color: "var(--brand)" }}>{it.label}</Link> : <span style={{ color: "var(--text)" }}>{it.label}</span>}
        </span>
      ))}
    </nav>
  );
}
