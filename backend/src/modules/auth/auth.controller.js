// Controller: đọc dữ liệu đã validate từ req.valid, gọi service, trả JSON.
// Express 5 tự chuyển lỗi của hàm async sang error handler, không cần try/catch.
import * as service from "./auth.service.js";

export async function register(req, res) {
  res.status(201).json(await service.register(req.valid.body));
}

export async function login(req, res) {
  res.json(await service.login(req.valid.body));
}

export async function me(req, res) {
  res.json(await service.me(req.user.id));
}
