// Dọn collection thí nghiệm của topic 04. Chạy: npm run topic -- 04-concurrency --cleanup --file=99
for (const c of ["exp_flash_stock", "exp_flash_orders"]) {
  print(`drop ${c}: ${db.getCollection(c).drop()}`);
}
