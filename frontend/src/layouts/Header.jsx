import { useCallback, useEffect, useRef, useState } from "react";
import { Link, NavLink, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { api } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import Icon from "../components/Icon";
import "./Header.css";

const QUICK_KEYWORDS = ["áo thun", "tai nghe bluetooth", "laptop gaming", "son kem", "giày chạy bộ", "nồi chiên không dầu"];

export default function Header() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [params] = useSearchParams();
  const [q, setQ] = useState(params.get("q") || "");
  const [cartCount, setCartCount] = useState(0);
  const cartRequest = useRef(0);

  const loadCartCount = useCallback(async () => {
    const sequence = ++cartRequest.current;
    if (!user) {
      setCartCount(0);
      return;
    }
    try {
      const cart = await api.get("/cart");
      if (sequence === cartRequest.current) setCartCount(Number(cart?.summary?.itemCount) || 0);
    } catch {
      // Badge là thông tin phụ; trang giỏ hàng sẽ hiển thị lỗi đầy đủ nếu API lỗi.
      if (sequence === cartRequest.current) setCartCount(0);
    }
  }, [user]);

  useEffect(() => {
    loadCartCount();
    return () => { cartRequest.current += 1; };
  }, [loadCartCount, location.pathname]);

  useEffect(() => {
    const update = (event) => {
      const count = Number(event.detail?.count);
      if (Number.isFinite(count) && count >= 0) {
        cartRequest.current += 1;
        setCartCount(count);
      }
      else loadCartCount();
    };
    window.addEventListener("bkmart:cart-updated", update);
    return () => window.removeEventListener("bkmart:cart-updated", update);
  }, [loadCartCount]);

  const submit = (e) => {
    e.preventDefault();
    navigate(`/search?q=${encodeURIComponent(q.trim())}`);
  };

  return (
    <header className="site-header">
      <div className="container topbar">
        {user?.role === "SELLER" && <Link to="/seller">Kênh người bán</Link>}
        {user?.role === "ADMIN" && <Link to="/admin">Trang quản trị</Link>}
        {(!user || user.role === "BUYER") && <Link to="/seller/register">Trở thành người bán</Link>}
        <span className="spacer" />
        {user ? (
          <div className="account-menu">
            <button className="account-trigger" type="button" aria-haspopup="true">
              <Icon name="user" size={16} /> {user.fullName}
            </button>
            <div className="account-dropdown" role="menu">
              <Link to="/account" role="menuitem">Tài khoản của tôi</Link>
              <Link to="/orders" role="menuitem">Đơn mua</Link>
              {user.role === "SELLER" && <Link to="/seller" role="menuitem">Kênh người bán</Link>}
              {user.role === "ADMIN" && <Link to="/admin" role="menuitem">Trang quản trị</Link>}
              <button type="button" role="menuitem" onClick={() => { logout(); navigate("/"); }}>Đăng xuất</button>
            </div>
          </div>
        ) : (
          <>
            <Link to="/register">Đăng ký</Link>
            <span className="divider" />
            <Link to="/login">Đăng nhập</Link>
          </>
        )}
      </div>

      <div className="container mainbar">
        <Link to="/" className="logo" aria-label="BKMart - Trang chủ">
          <img src="/favicon.svg" alt="" width="40" height="40" />
          <span>BKMart</span>
        </Link>

        <div className="search">
          <form className="search-box" onSubmit={submit} role="search">
            <input id="header-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm sản phẩm, thương hiệu, shop..." aria-label="Tìm kiếm" />
            <button type="submit" aria-label="Tìm kiếm"><Icon name="search" size={18} /></button>
          </form>
          <nav className="quick-keywords" aria-label="Từ khóa gợi ý">
            {QUICK_KEYWORDS.map((k) => <Link key={k} to={`/search?q=${encodeURIComponent(k)}`}>{k}</Link>)}
          </nav>
        </div>

        <NavLink to="/cart" className="cart-link" aria-label={`Giỏ hàng, ${cartCount} món`}>
          <Icon name="cart" size={28} />
          {user && cartCount > 0 && (
            <span className="cart-count" aria-hidden="true">{cartCount > 99 ? "99+" : cartCount}</span>
          )}
        </NavLink>
      </div>
    </header>
  );
}
