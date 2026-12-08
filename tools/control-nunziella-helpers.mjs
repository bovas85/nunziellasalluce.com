export const DEFAULT_LOCAL_ORIGIN = "http://127.0.0.1:3000";

export const BOOLEAN_FLAGS = new Set([
  "json",
  "record",
  "mobile",
  "check",
  "live",
  "help",
]);

export function parseCliArgs(argv) {
  const positionals = [];
  const flags = {};

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg.startsWith("--")) {
      const eqIdx = arg.indexOf("=");
      if (eqIdx !== -1) {
        flags[arg.slice(2, eqIdx)] = arg.slice(eqIdx + 1);
      } else {
        const key = arg.slice(2);
        const next = argv[i + 1];
        if (
          !BOOLEAN_FLAGS.has(key) &&
          next !== undefined &&
          !next.startsWith("--")
        ) {
          flags[key] = next;
          i += 1;
        } else {
          flags[key] = true;
        }
      }
    } else {
      positionals.push(arg);
    }
  }

  return {
    command: positionals[0] || "help",
    positionals: positionals.slice(1),
    flags,
  };
}

export function normalizeOrigin(origin) {
  return String(origin || DEFAULT_LOCAL_ORIGIN).replace(/\/$/, "");
}
