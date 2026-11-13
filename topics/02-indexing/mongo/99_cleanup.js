// Xóa toàn bộ collection thí nghiệm của topic 02 (tiền tố exp_idx_), không đụng dữ liệu ứng dụng.
for (const name of ["exp_idx_products", "exp_idx_special", "exp_idx_write"]) {
  db[name].drop();
}
print("Đã xóa dữ liệu thí nghiệm topic 02");
