import { describe, it, expect } from "vitest";
import { orgOf } from "@liveboard/shared";
import { MemoryStore } from "./store.js";

describe("orgOf", () => {
  it("extracts the email domain as the organization", () => {
    expect(orgOf("alice@gmail.com")).toBe("gmail.com");
    expect(orgOf("Bob@ACME.io")).toBe("acme.io");
  });

  it("same domain means same org, different domain does not", () => {
    expect(orgOf("a@gmail.com")).toBe(orgOf("b@gmail.com"));
    expect(orgOf("a@gmail.com")).not.toBe(orgOf("a@outlook.com"));
  });
});

describe("org directory", () => {
  it("lists only users with the same email domain", async () => {
    const store = new MemoryStore();
    const mk = (id: string, email: string) => ({
      id,
      email,
      name: id,
      passHash: "x",
      createdAt: Date.now(),
      role: "member" as const,
      status: "active" as const,
      statusText: "",
      title: "",
      avatarUrl: null,
      disabled: false,
    });
    await store.createUser(mk("u1", "a@gmail.com"));
    await store.createUser(mk("u2", "b@gmail.com"));
    await store.createUser(mk("u3", "c@acme.io"));
    const gmail = await store.listUsersByOrg("gmail.com");
    expect(gmail.map((u) => u.id).sort()).toEqual(["u1", "u2"]);
    expect(await store.listUsersByOrg("acme.io")).toHaveLength(1);
    // No suffix-overlap false positives: "mail.com" must not match "@gmail.com"
    expect(await store.listUsersByOrg("mail.com")).toHaveLength(0);
  });
});
