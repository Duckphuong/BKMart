// Hiển thị số sao: <Rating value={4.3} />  (dùng cho thẻ sản phẩm, trang chi tiết, review)
import Icon from "./Icon";

export default function Rating({ value = 0, size = 14, showNumber = false }) {
  const full = Math.round(value);
  return (
    <span className="row" style={{ gap: 1, color: "#f5a524" }} aria-label={`${value} trên 5 sao`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Icon key={i} name="star" size={size} filled={i <= full} />
      ))}
      {showNumber && <span style={{ marginLeft: 4, color: "var(--text)" }}>{Number(value).toFixed(1)}</span>}
    </span>
  );
}
