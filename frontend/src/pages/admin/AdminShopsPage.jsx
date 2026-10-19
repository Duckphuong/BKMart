// TV1 — F2 · Quản lý shop
// Thay toàn bộ <FeaturePage> bằng giao diện thật khi làm. Xem hướng dẫn ở frontend/README.md
import FeaturePage from "../../components/FeaturePage";

export default function AdminShopsPage() {
  return (
    <FeaturePage
      title="Quản lý shop"
      dashboard
      owner="TV1"
      feature="F2 · Quản lý shop"
      api={["GET /api/admin/shops?status=&q=&page=","PATCH /api/admin/shops/:id/status"]}
    >
      <ul>
        <li>Danh sách shop kèm số sản phẩm, số đơn, doanh thu (JOIN + GROUP BY)</li>
        <li>Khóa/mở khóa shop</li>
      </ul>
    </FeaturePage>
  );
}
