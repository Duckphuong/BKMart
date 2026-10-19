import { HttpError } from "../utils/http-error.js";

// validate({ body: schema, query: schema, params: schema })
// Dữ liệu đã kiểm tra + ép kiểu được gắn vào req.valid.body / req.valid.query / req.valid.params.
// Controller chỉ đọc từ req.valid, không đọc req.body trực tiếp.
export const validate = (schemas) => (req, _res, next) => {
  req.valid = {};
  for (const part of ["params", "query", "body"]) {
    if (!schemas[part]) continue;
    const result = schemas[part].safeParse(req[part] ?? {});
    if (!result.success) {
      const details = result.error.issues.map((i) => ({ field: i.path.join("."), message: i.message }));
      return next(HttpError.badRequest("Dữ liệu không hợp lệ", details));
    }
    req.valid[part] = result.data;
  }
  next();
};
