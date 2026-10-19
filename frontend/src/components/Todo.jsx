// Ô đánh dấu "chức năng chưa làm" để cả nhóm biết trang nào của ai.
// Người phụ trách XÓA <Todo> và thay bằng giao diện thật khi làm xong.
//   <Todo owner="TV2" feature="F3 · Tìm kiếm & lọc sản phẩm" api={["GET /api/products?q=&categoryId=&minPrice=..."]}>
//     Mô tả ngắn cần hiển thị gì
//   </Todo>
import "./Todo.css";

export default function Todo({ owner, feature, api = [], children }) {
  return (
    <section className="todo">
      <div className="todo-head">
        <span className="badge badge-warning">Chưa làm</span>
        <strong>{feature}</strong>
        <span className="spacer" />
        <span className="badge badge-brand">Phụ trách: {owner}</span>
      </div>
      {children && <div className="todo-body">{children}</div>}
      {api.length > 0 && (
        <div className="todo-api">
          <span className="muted">API cần làm:</span>
          {api.map((a) => <code key={a}>{a}</code>)}
        </div>
      )}
    </section>
  );
}
