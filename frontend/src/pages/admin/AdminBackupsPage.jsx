// TV1 — Topic 01 + 06 · Storage & Backup trong ứng dụng
// Thay toàn bộ <FeaturePage> bằng giao diện thật khi làm. Xem hướng dẫn ở frontend/README.md
import FeaturePage from "../../components/FeaturePage";

export default function AdminBackupsPage() {
  return (
    <FeaturePage
      title="Lưu trữ & sao lưu"
      dashboard
      owner="TV1"
      feature="Topic 01 + 06 · Storage & Backup trong ứng dụng"
      api={["GET /api/admin/storage","POST /api/admin/storage/backups","GET /api/admin/storage/backups","GET /api/admin/storage/flashback"]}
    >
      <ul>
        <li>Dung lượng thật của từng bảng Oracle / collection MongoDB</li>
        <li>Nút tạo bản sao lưu (Data Pump / mongodump), lịch sử các lần sao lưu</li>
        <li>Flashback Query: số dòng của 1 bảng tại N phút trước</li>
      </ul>
    </FeaturePage>
  );
}
