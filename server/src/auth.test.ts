import { describe, it, expect } from "vitest";
import { hashPassword, verifyPassword, signToken, verifyToken } from "./auth.js";

describe("password hashing", () => {
  it("verifies the correct password", () => {
    const stored = hashPassword("hunter2secret");
    expect(verifyPassword("hunter2secret", stored)).toBe(true);
  });

  it("rejects a wrong password", () => {
    const stored = hashPassword("hunter2secret");
    expect(verifyPassword("hunter2wrong", stored)).toBe(false);
  });

  it("produces unique salts", () => {
    expect(hashPassword("same")).not.toBe(hashPassword("same"));
  });

  it("rejects malformed stored hashes", () => {
    expect(verifyPassword("x", "garbage")).toBe(false);
    expect(verifyPassword("x", "")).toBe(false);
  });
});

describe("tokens", () => {
  it("round-trips a payload", () => {
    const token = signToken({ sub: "u123", name: "Ada" });
    const payload = verifyToken(token);
    expect(payload).toEqual({ sub: "u123", name: "Ada" });
  });

  it("rejects tampered tokens", () => {
    const token = signToken({ sub: "u123", name: "Ada" });
    expect(verifyToken(token.slice(0, -2) + "xx")).toBeNull();
    expect(verifyToken("not.a.token")).toBeNull();
  });
});
