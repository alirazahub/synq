import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import jwt from "jsonwebtoken";
import type { NextFunction, Request, Response } from "express";
import { config } from "./config.js";

/* ── Passwords: scrypt with per-user salt (no native deps) ── */

const SCRYPT_KEYLEN = 64;

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, SCRYPT_KEYLEN).toString("hex");
  return `s1$${salt}$${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [scheme, salt, hash] = stored.split("$");
  if (scheme !== "s1" || !salt || !hash) return false;
  const candidate = scryptSync(password, salt, SCRYPT_KEYLEN);
  const expected = Buffer.from(hash, "hex");
  return candidate.length === expected.length && timingSafeEqual(candidate, expected);
}

/* ── Tokens ── */

export interface TokenPayload {
  sub: string; // account id
  name: string;
}

export function signToken(payload: TokenPayload): string {
  return jwt.sign(payload, config.JWT_SECRET, { expiresIn: "7d" });
}

export function verifyToken(token: string): TokenPayload | null {
  try {
    const decoded = jwt.verify(token, config.JWT_SECRET);
    if (typeof decoded === "string" || !decoded.sub) return null;
    return { sub: String(decoded.sub), name: String(decoded.name ?? "") };
  } catch {
    return null;
  }
}

/* ── Express middleware ── */

export interface AuthedRequest extends Request {
  auth?: TokenPayload;
}

export function readBearer(req: Request): TokenPayload | null {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) return null;
  return verifyToken(header.slice(7));
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const payload = readBearer(req);
  if (!payload) return res.status(401).json({ error: "Authentication required" });
  req.auth = payload;
  next();
}
