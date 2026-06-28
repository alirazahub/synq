import { config } from "./config.js";

type Level = "debug" | "info" | "warn" | "error";
const LEVELS: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 };
const threshold = LEVELS[config.LOG_LEVEL];

/** Minimal structured logger: JSON lines in production, pretty in dev. */
function log(level: Level, msg: string, meta?: Record<string, unknown>) {
  if (LEVELS[level] < threshold) return;
  if (config.NODE_ENV === "production") {
    console[level === "debug" ? "log" : level](
      JSON.stringify({ level, msg, ts: new Date().toISOString(), ...meta })
    );
  } else {
    const extra = meta && Object.keys(meta).length ? ` ${JSON.stringify(meta)}` : "";
    console[level === "debug" ? "log" : level](`[${level}] ${msg}${extra}`);
  }
}

export const logger = {
  debug: (msg: string, meta?: Record<string, unknown>) => log("debug", msg, meta),
  info: (msg: string, meta?: Record<string, unknown>) => log("info", msg, meta),
  warn: (msg: string, meta?: Record<string, unknown>) => log("warn", msg, meta),
  error: (msg: string, meta?: Record<string, unknown>) => log("error", msg, meta),
};
