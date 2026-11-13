// Pure parser for the SQL*Plus subset used by migrations and Topic 03.
// No drivers, environment loading, file access, or statement execution on import.
// Returns {sql} and {prompt} entries. PL/SQL blocks terminate on a line containing '/'.
export function parseSql(source) {
  const statements = [];
  let buffer = "", block = false, quote = false;
  for (const line of source.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!buffer.trim() && (!trimmed || trimmed.startsWith("--"))) continue;
    if (!buffer.trim() && /^(SET|WHENEVER|EXIT)\b/i.test(trimmed)) continue;
    if (!buffer.trim() && /^PROMPT(?:\s|$)/i.test(trimmed)) {
      statements.push({ prompt: trimmed.replace(/^PROMPT\s*/i, "") });
      continue;
    }
    if (block && trimmed === "/") {
      statements.push({ sql: buffer.trim() }); buffer = ""; block = false; quote = false;
      continue;
    }
    if (!buffer.trim()) block = /^(BEGIN|DECLARE)\b|^CREATE\s+(OR\s+REPLACE\s+)?(PROCEDURE|FUNCTION|TRIGGER|PACKAGE)\b/i.test(trimmed);
    if (block) { buffer += line + "\n"; continue; }
    for (let index = 0; index < line.length; index++) {
      const character = line[index];
      if (!quote && character === "-" && line[index + 1] === "-") break;
      if (character === "'") {
        if (quote && line[index + 1] === "'") { buffer += "''"; index++; continue; }
        quote = !quote;
      }
      if (character === ";" && !quote) {
        if (buffer.trim()) statements.push({ sql: buffer.trim() });
        buffer = "";
      } else buffer += character;
    }
    buffer += "\n";
  }
  if (buffer.trim()) throw new Error("Unterminated SQL statement or PL/SQL block");
  return statements;
}
