export default function Footer() {
  return (
    <footer style={{ background: "var(--surface)", borderTop: "3px solid var(--brand)", marginTop: 24 }}>
      <div className="container row" style={{ padding: "20px 16px", justifyContent: "space-between" }}>
        <div>
          <strong>BKMart</strong>
          <div className="muted">Bài tập lớn Hệ Quản trị Cơ sở Dữ liệu · HK261 · Oracle + MongoDB</div>
        </div>
        <div className="muted">Sản phẩm demo phục vụ học tập, không phải sàn thương mại thật.</div>
      </div>
    </footer>
  );
}
