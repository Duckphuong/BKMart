// Đường dẫn tương thích cho cả `topics/_bench/bench.js` (trong phan-cong.html)
// và `topics/_tools/bench.mjs` (trong viec-tung-thanh-vien.html).
export { runBench, writeCsv, percentile } from "../_tools/bench.mjs";

import path from "node:path";
import { fileURLToPath } from "node:url";
const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  await import("../_tools/bench.mjs");
}
