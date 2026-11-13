// Pure preflight: reject ambiguous or unsupported options before launching scripts.
export function parseTopicOptions(topic, args = []) {
  const options = { only: undefined, filter: "", cleanup: false, checkOnly: false, runs: 1000 };
  const seen = new Set();
  for (const argument of args) {
    const name = argument.split("=")[0];
    if (seen.has(name)) throw new Error(`Duplicate topic option: ${name}`);
    seen.add(name);
    if (argument === "--cleanup") options.cleanup = true;
    else if (/^--only=(oracle|mongo)$/.test(argument)) options.only = argument.slice(7);
    else if (/^--file=.+$/.test(argument)) options.filter = argument.slice(7);
    else if (argument === "--check" && topic === "03-transaction") options.checkOnly = true;
    else if (/^--runs=\d+$/.test(argument) && topic === "03-transaction") options.runs = Number(argument.slice(7));
    else throw new Error(`Unsupported option for ${topic}: ${argument}`);
  }
  if (!Number.isInteger(options.runs) || options.runs < 1 || options.runs > 100000)
    throw new Error("--runs must be an integer from 1 to 100000");
  return options;
}
