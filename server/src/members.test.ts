import { describe, it, expect, beforeEach } from "vitest";
import type { Board } from "@liveboard/shared";
import { roleAtLeast } from "@liveboard/shared";
import * as ops from "./board-ops.js";

const actor = { name: "Owner", color: "#22d3ee" };

let board: Board;
beforeEach(() => {
  board = ops.defaultBoard("b_test", "Test board", { id: "u_owner", name: "Owner" });
});

describe("defaultBoard ownership", () => {
  it("registers the creator as owner", () => {
    expect(board.ownerId).toBe("u_owner");
    expect(board.members["u_owner"]?.role).toBe("owner");
    expect(board.linkAccess).toBe("none");
  });

  it("system boards have no members and configurable link access", () => {
    const demo = ops.defaultBoard("demo", "Demo", undefined, "editor");
    expect(demo.ownerId).toBe("system");
    expect(Object.keys(demo.members)).toHaveLength(0);
    expect(demo.linkAccess).toBe("editor");
  });
});

describe("addMember", () => {
  it("adds a new member with the given role", () => {
    ops.addMember(board, "u_2", "Grace", "editor");
    expect(board.members["u_2"]).toMatchObject({ name: "Grace", role: "editor" });
  });

  it("upgrades viewer to editor but never downgrades", () => {
    ops.addMember(board, "u_2", "Grace", "viewer");
    ops.addMember(board, "u_2", "Grace", "editor");
    expect(board.members["u_2"]!.role).toBe("editor");
    ops.addMember(board, "u_2", "Grace", "viewer");
    expect(board.members["u_2"]!.role).toBe("editor");
  });
});

describe("setMemberRole", () => {
  it("changes a member's role", () => {
    ops.addMember(board, "u_2", "Grace", "editor");
    ops.setMemberRole(board, actor, "u_2", "viewer");
    expect(board.members["u_2"]!.role).toBe("viewer");
  });

  it("refuses to change the owner's role", () => {
    expect(() => ops.setMemberRole(board, actor, "u_owner", "viewer")).toThrow(ops.OpError);
  });

  it("throws for unknown members", () => {
    expect(() => ops.setMemberRole(board, actor, "ghost", "viewer")).toThrow(ops.OpError);
  });
});

describe("removeMember", () => {
  it("removes a member", () => {
    ops.addMember(board, "u_2", "Grace", "editor");
    ops.removeMember(board, actor, "u_2");
    expect(board.members["u_2"]).toBeUndefined();
  });

  it("refuses to remove the owner", () => {
    expect(() => ops.removeMember(board, actor, "u_owner")).toThrow(ops.OpError);
  });
});

describe("setLinkAccess", () => {
  it("updates link access", () => {
    ops.setLinkAccess(board, actor, "viewer");
    expect(board.linkAccess).toBe("viewer");
  });
});

describe("roleAtLeast", () => {
  it("orders roles owner > editor > viewer", () => {
    expect(roleAtLeast("owner", "editor")).toBe(true);
    expect(roleAtLeast("editor", "editor")).toBe(true);
    expect(roleAtLeast("viewer", "editor")).toBe(false);
    expect(roleAtLeast("editor", "owner")).toBe(false);
  });
});
