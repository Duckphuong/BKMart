// Xóa toàn bộ collection thí nghiệm của topic 05 (tiền tố exp_qp_), không đụng dữ liệu ứng dụng.
for (const name of ["exp_qp_stats", "exp_qp_shops", "exp_qp_orders", "exp_qp_items", "exp_qp_orders_embedded"]) {
  db[name].drop();
}
print("Đã xóa dữ liệu thí nghiệm topic 05");
