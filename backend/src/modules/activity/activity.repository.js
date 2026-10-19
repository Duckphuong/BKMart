// Ghi nhật ký hoạt động vào MongoDB (activity_logs).
// Dùng ở mọi module: logActivity(req.user?.id, "SEARCH", { keyword })
// Không await ở nơi gọi cũng được: log thất bại không được làm hỏng request chính.
import { col } from "../../db/mongo.js";

export async function logActivity(userId, action, meta = {}) {
  try {
    const doc = { action, meta, at: new Date() };
    if (userId) doc.userId = userId;
    await col("activity_logs").insertOne(doc);
  } catch (err) {
    console.warn("[activity_logs] ghi log thất bại:", err.message);
  }
}
