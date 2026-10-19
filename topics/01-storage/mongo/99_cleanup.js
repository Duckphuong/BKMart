// Xóa toàn bộ collection thí nghiệm của topic 01 (tiền tố exp_), không đụng dữ liệu ứng dụng.
for (const name of db.getCollectionNames().filter((n) => n.startsWith("exp_"))) {
  db.getCollection(name).drop();
  print("dropped " + name);
}
