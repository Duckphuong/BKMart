// Run only for an intentionally coordinated crash demo. This script does not kill a DB.
// Keep it running while another terminal kills the selected verification container.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import oracledb from "oracledb";
import { config } from "../../database/seed/config.js";

const resultDirectory = path.join(path.dirname(fileURLToPath(import.meta.url)), "results");
fs.mkdirSync(resultDirectory, { recursive: true });
const output = path.join(resultDirectory, "oracle-uncommitted-session.txt");
fs.writeFileSync(output, "");
const log = (message) => {
  const line = `${new Date().toISOString()} ${message}`;
  console.log(line); fs.appendFileSync(output, line + "\n");
};
let stopped = false;
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => { stopped = true; });
const connection = await oracledb.getConnection(config.oracle);
connection.callTimeout = 5000;
try {
  const marker = await connection.execute("SELECT COUNT(*) FROM exp_t03_durability WHERE marker='COMMITTED_BEFORE_KILL'", {}, { outFormat: oracledb.OUT_FORMAT_ARRAY });
  if (marker.rows[0][0] !== 1) throw new Error("Run the durability marker experiment before holding an uncommitted session");
  // Remove a marker left by an accidentally committed previous manual demonstration.
  // The fixed table and key are the only data changed by this helper.
  await connection.execute("DELETE FROM exp_t03_durability WHERE marker='UNCOMMITTED_BEFORE_KILL'", {}, { autoCommit: false });
  await connection.commit();
  await connection.execute("INSERT INTO exp_t03_durability(marker) VALUES ('UNCOMMITTED_BEFORE_KILL')", {}, { autoCommit: false });
  log("READY: UNCOMMITTED_BEFORE_KILL inserted; transaction remains open. No container was killed by this script.");
  const deadline = Date.now() + 180000;
  while (!stopped && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    try { await connection.execute("SELECT 1 FROM dual"); }
    catch (error) {
      log(`Database connection was interrupted: ${error.code || error.message}`);
      log("Run verify-durability.mjs after restart to check actual recovery; disconnect alone does not prove durability.");
      stopped = true;
      break;
    }
  }
  if (!stopped) {
    log("TIMEOUT: no crash observed within 3 minutes; rolling back held marker.");
    process.exitCode = 1;
  }
} finally {
  try { await connection.rollback(); } catch { /* The server may have been deliberately killed. */ }
  try { await connection.close(); } catch { /* Connection loss is expected in the crash demo. */ }
}
