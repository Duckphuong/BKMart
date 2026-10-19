// Lỗi có HTTP status. Ném ra ở service: throw HttpError.notFound("Không tìm thấy sản phẩm")
export class HttpError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
  static badRequest(message, details) { return new HttpError(400, "BAD_REQUEST", message, details); }
  static unauthorized(message = "Bạn cần đăng nhập") { return new HttpError(401, "UNAUTHORIZED", message); }
  static forbidden(message = "Bạn không có quyền thực hiện thao tác này") { return new HttpError(403, "FORBIDDEN", message); }
  static notFound(message = "Không tìm thấy dữ liệu") { return new HttpError(404, "NOT_FOUND", message); }
  static conflict(message, details) { return new HttpError(409, "CONFLICT", message, details); }
}
