import { Link } from "react-router-dom";
import { EmptyState } from "../components/States";

export default function NotFoundPage() {
  return (
    <div className="container page">
      <EmptyState title="Không tìm thấy trang" description="Đường dẫn không tồn tại hoặc đã bị thay đổi."
        action={<Link to="/" className="btn btn-primary">Về trang chủ</Link>} />
    </div>
  );
}
