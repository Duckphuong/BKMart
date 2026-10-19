import { HttpError } from "../utils/http-error.js";

// Đổi lỗi từ DB thành thông báo dễ hiểu. Mã lỗi gốc vẫn được trả về trong "dbError" để debug/demo.
const ORACLE_ERRORS = {
  1: [409, "DUPLICATE", "Dữ liệu bị trùng (vi phạm ràng buộc UNIQUE)"],
  1400: [400, "MISSING_VALUE", "Thiếu dữ liệu bắt buộc"],
  2290: [400, "CHECK_VIOLATION", "Dữ liệu vi phạm ràng buộc nghiệp vụ"],
  2291: [400, "FK_NOT_FOUND", "Dữ liệu tham chiếu không tồn tại"],
  2292: [409, "FK_IN_USE", "Không thể xóa vì đang có dữ liệu khác tham chiếu tới"],
  60: [409, "DEADLOCK", "Phát hiện deadlock, vui lòng thử lại"],
  8177: [409, "SERIALIZE_FAILED", "Xung đột giao dịch đồng thời, vui lòng thử lại"],
  54: [409, "RESOURCE_BUSY", "Dữ liệu đang được người khác cập nhật, vui lòng thử lại"],
};

export function notFound(req, _res, next) {
  next(new HttpError(404, "ROUTE_NOT_FOUND", `Không có API ${req.method} ${req.originalUrl}`));
}

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, _next) {
  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: { code: err.code, message: err.message, details: err.details } });
  }
  // Lỗi Oracle: err.errorNum (vd 2290), err.message bắt đầu bằng "ORA-02290: ..."
  if (err.errorNum && ORACLE_ERRORS[err.errorNum]) {
    const [status, code, message] = ORACLE_ERRORS[err.errorNum];
    return res.status(status).json({ error: { code, message, dbError: err.message.split("\n")[0] } });
  }
  // Lỗi MongoDB
  if (err.code === 11000) {
    return res.status(409).json({ error: { code: "DUPLICATE", message: "Dữ liệu bị trùng", dbError: err.message } });
  }
  if (err.code === 121) {
    return res.status(400).json({ error: { code: "SCHEMA_VALIDATION", message: "Document không qua được $jsonSchema validator", dbError: err.message } });
  }
  if (err.type === "entity.parse.failed") {
    return res.status(400).json({ error: { code: "BAD_JSON", message: "Body không phải JSON hợp lệ" } });
  }
  console.error(`[${req.method} ${req.originalUrl}]`, err);
  res.status(500).json({ error: { code: "INTERNAL", message: "Lỗi máy chủ", dbError: err.message } });
}
