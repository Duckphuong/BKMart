// Gọi API backend. Tự gắn token, tự parse JSON, lỗi ném ra ApiError.
//
//   import { api } from "../api/client";
//   const tree = await api.get("/categories");
//   const page = await api.get("/products", { q: "áo", page: 2 });   // -> /api/products?q=%C3%A1o&page=2
//   await api.post("/cart/items", { productId: 1, quantity: 2 });
//
// Bắt lỗi:  catch (err) { err.status, err.code, err.message, err.fieldErrors["email"] }
const TOKEN_KEY = "bkmart_token";

export const tokenStore = {
  get: () => localStorage.getItem(TOKEN_KEY),
  set: (t) => localStorage.setItem(TOKEN_KEY, t),
  clear: () => localStorage.removeItem(TOKEN_KEY),
};

export class ApiError extends Error {
  constructor(status, body) {
    const e = body?.error || {};
    super(e.message || `Lỗi ${status}`);
    this.status = status;
    this.code = e.code;
    this.details = e.details ?? [];
    this.dbError = e.dbError;
    // { email: "Email không hợp lệ", password: "..." } -> hiển thị dưới từng ô input
    this.fieldErrors = Object.fromEntries(
      (Array.isArray(this.details) ? this.details : []).map((d) => [d.field, d.message]),
    );
  }
}

function buildUrl(path, params) {
  const url = new URL("/api" + path, window.location.origin);
  for (const [k, v] of Object.entries(params || {}))
    if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, v);
  return url.pathname + url.search;
}

async function request(method, path, { params, body } = {}) {
  const token = tokenStore.get();
  let res;
  try {
    res = await fetch(buildUrl(path, params), {
      method,
      headers: { ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, { error: { code: "NETWORK", message: "Không kết nối được máy chủ. Backend đã chạy chưa?" } });
  }
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) {
    // Token hết hạn -> báo cho AuthContext đăng xuất
    if (res.status === 401 && token) window.dispatchEvent(new Event("bkmart:unauthorized"));
    throw new ApiError(res.status, data);
  }
  return data;
}

export const api = {
  get: (path, params) => request("GET", path, { params }),
  post: (path, body) => request("POST", path, { body: body ?? {} }),
  put: (path, body) => request("PUT", path, { body: body ?? {} }),
  patch: (path, body) => request("PATCH", path, { body: body ?? {} }),
  del: (path) => request("DELETE", path),
};
