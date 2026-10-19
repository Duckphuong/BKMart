// Khung trang tạm cho chức năng chưa làm: tiêu đề + <Todo>.
// dashboard = true khi trang nằm trong Kênh người bán / Trang quản trị (đã có padding sẵn).
import Todo from "./Todo";

export default function FeaturePage({ title, dashboard = false, children, ...todo }) {
  const body = (
    <>
      <h1 style={{ fontSize: 22 }}>{title}</h1>
      <Todo {...todo}>{children}</Todo>
    </>
  );
  return dashboard ? body : <div className="container page">{body}</div>;
}
