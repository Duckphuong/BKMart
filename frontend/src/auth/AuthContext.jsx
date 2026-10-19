// Trạng thái đăng nhập dùng chung toàn app.
//   const { user, login, logout } = useAuth();
//   user = null (khách) | { id, email, fullName, role: "BUYER"|"SELLER"|"ADMIN", shop: { id, name } | null }
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { api, tokenStore } from "../api/client";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false); // đã kiểm tra token cũ xong chưa

  const logout = useCallback(() => {
    tokenStore.clear();
    setUser(null);
  }, []);

  // Dùng khi API trả về { token, user } mới (đăng nhập, đăng ký, mở shop -> role đổi)
  const applySession = useCallback(({ token, user }) => {
    tokenStore.set(token);
    setUser(user);
    return user;
  }, []);

  const login = useCallback(async (email, password) => applySession(await api.post("/auth/login", { email, password })), [applySession]);
  const register = useCallback(async (form) => applySession(await api.post("/auth/register", form)), [applySession]);
  const refresh = useCallback(async () => setUser(await api.get("/auth/me")), []);

  // Mở lại trang: nếu còn token thì lấy lại thông tin user
  useEffect(() => {
    if (!tokenStore.get()) return setReady(true);
    refresh().catch(logout).finally(() => setReady(true));
  }, [refresh, logout]);

  useEffect(() => {
    window.addEventListener("bkmart:unauthorized", logout);
    return () => window.removeEventListener("bkmart:unauthorized", logout);
  }, [logout]);

  const value = useMemo(() => ({ user, ready, login, register, logout, refresh, applySession }), [user, ready, login, register, logout, refresh, applySession]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
