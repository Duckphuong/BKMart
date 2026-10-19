// Bọc route cần đăng nhập / cần quyền:
//   <Route element={<RequireAuth roles={["SELLER"]} />}> ...các route con... </Route>
import { Link, Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "./AuthContext";
import { Loading, EmptyState } from "../components/States";

export default function RequireAuth({ roles }) {
  const { user, ready } = useAuth();
  const location = useLocation();

  if (!ready) return <Loading />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  if (roles && !roles.includes(user.role))
    return (
      <div className="container page">
        <EmptyState title="Bạn không có quyền truy cập trang này" description={`Trang này dành cho: ${roles.join(", ")}. Tài khoản của bạn là ${user.role}.`}
          action={<Link to="/" className="btn btn-primary">Về trang chủ</Link>} />
      </div>
    );
  return <Outlet />;
}
