// TV4 — F9 · Số liệu nhanh toàn sàn
// Thay toàn bộ <FeaturePage> bằng giao diện thật khi làm. Xem hướng dẫn ở frontend/README.md
import FeaturePage from "../../components/FeaturePage";

export default function AdminHomePage() {
  return (
    <FeaturePage
      title="Tổng quan quản trị"
      dashboard
      owner="TV4"
      feature="F9 · Số liệu nhanh toàn sàn"
      api={["GET /api/stats/admin/summary"]}
    >
      <ul>
        <li>Thẻ số liệu: tổng đơn hôm nay, GMV tháng, số shop đang hoạt động, số người dùng mới</li>
      </ul>
    </FeaturePage>
  );
}
