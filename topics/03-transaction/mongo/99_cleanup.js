module.exports = async function run({ db, log }) {
  // Explicit allowlist; never enumerate and delete arbitrary collections.
  for (const name of ["exp_t03_products", "exp_t03_orders", "exp_t03_payments", "exp_t03_embedded_orders", "exp_t03_durability", "exp_t03_bench_products", "exp_t03_bench_orders", "exp_t03_bench_payments", "exp_t03_embed_bench_products", "exp_t03_embed_bench_orders", "exp_t03_embed_bench_items", "exp_t03_embed_bench_payments"]) {
    try { await db.collection(name).drop(); log(`Dropped ${name}`); }
    catch (error) { if (error.code !== 26) throw error; }
  }
};
