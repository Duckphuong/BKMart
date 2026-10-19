// Layout cho Kênh người bán (/seller) và Trang quản trị (/admin): sidebar trái + nội dung.
// Thêm mục menu: sửa SELLER_MENU / ADMIN_MENU bên dưới.
import { Link, NavLink, Outlet, useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import Icon from "../components/Icon";
import "./DashboardLayout.css";

export const SELLER_MENU = [
  { to: "/seller", label: "Tổng quan", icon: "home", end: true },
  { to: "/seller/products", label: "Sản phẩm của tôi", icon: "box" },        // TV1 - F1
  { to: "/seller/orders", label: "Đơn hàng", icon: "receipt" },              // TV3 - F7
  { to: "/seller/dashboard", label: "Doanh thu", icon: "chart" },           // TV4 - F9
];

export const ADMIN_MENU = [
  { to: "/admin", label: "Tổng quan", icon: "home", end: true },
  { to: "/admin/categories", label: "Danh mục", icon: "list" },              // TV1 - F2
  { to: "/admin/shops", label: "Shop", icon: "store" },                      // TV1 - F2
  { to: "/admin/flash-sales", label: "Flash sale", icon: "bolt" },           // TV4 - F8
  { to: "/admin/dashboard", label: "Thống kê toàn sàn", icon: "chart" },    // TV4 - F9
  { to: "/admin/backups", label: "Lưu trữ & sao lưu", icon: "database" },   // TV1 - topic 01 + 06
];

export default function DashboardLayout({ title, menu }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  return (
    <div className="dash">
      <aside className="dash-side">
        <Link to="/" className="dash-logo"><img src="/favicon.svg" alt="" width="30" height="30" /> BKMart</Link>
        <div className="dash-title">{title}</div>
        <nav>
          {menu.map((m) => (
            <NavLink key={m.to} to={m.to} end={m.end}><Icon name={m.icon} /> {m.label}</NavLink>
          ))}
        </nav>
      </aside>
      <div className="dash-body">
        <header className="dash-top">
          <span className="muted">{user?.shop ? `Shop: ${user.shop.name}` : user?.email}</span>
          <span className="spacer" />
          <Link to="/" className="btn btn-sm">Về trang mua sắm</Link>
          <button className="btn btn-sm" onClick={() => { logout(); navigate("/"); }}><Icon name="logout" size={15} /> Đăng xuất</button>
        </header>
        <main className="dash-main"><Outlet /></main>
      </div>
    </div>
  );
}
