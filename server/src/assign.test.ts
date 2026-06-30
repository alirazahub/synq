import { describe, it, expect, beforeEach } from "vitest";
import type { Board } from "@liveboard/shared";
import * as ops from "./board-ops.js";

/** Actors with full identity, as the socket layer provides at runtime. */
const owner = { name: "Olivia", color: "#22d3ee", userId: "u_owner", role: "owner" as const };
const editor = { name: "Ed", color: "#a78bfa", userId: "u_editor", role: "editor" as const };
const editor2 = { name: "Eva", color: "#f472b6", userId: "u_editor2", role: "editor" as const };
const guest = { name: "Guest", color: "#94a3b8", userId: null, role: "editor" as const };

let board: Board;
let cardId: string;
beforeEach(() => {
  board = ops.defaultBoard("b_test", "Test board", { id: "u_owner", name: "Olivia" });
  ops.addMember(board, "u_editor", "Ed", "editor");
  ops.addMember(board, "u_editor2", "Eva", "editor");
  cardId = board.columns[0]!.cardIds[0]!;
});

describe("assignment rules", () => {
  it("owner can assign any member", () => {
    ops.assignCard(board, owner, cardId, "u_editor");
    expect(board.cards[cardId]!.assignees).toEqual(["u_editor"]);
  });

  it("editors can claim a task for themselves", () => {
    ops.assignCard(board, editor, cardId, "u_editor");
    expect(board.cards[cardId]!.assignees).toContain("u_editor");
  });

  it("editors cannot assign other people", () => {
    expect(() => ops.assignCard(board, editor, cardId, "u_editor2")).toThrow("owner");
  });

  it("only board members can be assigned", () => {
    expect(() => ops.assignCard(board, owner, cardId, "u_stranger")).toThrow("not a member");
  });

  it("rejects duplicates and caps assignees at 6", () => {
    ops.assignCard(board, owner, cardId, "u_editor");
    expect(() => ops.assignCard(board, owner, cardId, "u_editor")).toThrow("already");
    for (let i = 0; i < 5; i++) {
      ops.addMember(board, `u_x${i}`, `X${i}`, "editor");
      ops.assignCard(board, owner, cardId, `u_x${i}`);
    }
    ops.addMember(board, "u_x9", "X9", "editor");
    expect(() => ops.assignCard(board, owner, cardId, "u_x9")).toThrow("Max 6");
  });

  it("owner can unassign anyone; editors only themselves", () => {
    ops.assignCard(board, owner, cardId, "u_editor");
    ops.assignCard(board, editor2, cardId, "u_editor2");
    expect(() => ops.unassignCard(board, editor, cardId, "u_editor2")).toThrow("owner");
    ops.unassignCard(board, editor, cardId, "u_editor");
    ops.unassignCard(board, owner, cardId, "u_editor2");
    expect(board.cards[cardId]!.assignees).toEqual([]);
  });
});

describe("card locking", () => {
  beforeEach(() => {
    ops.assignCard(board, owner, cardId, "u_editor");
  });

  it("owner or an assignee can lock; other editors cannot", () => {
    expect(() => ops.setCardLock(board, editor2, cardId, true)).toThrow("owner or an assignee");
    ops.setCardLock(board, editor, cardId, true);
    expect(board.cards[cardId]!.locked).toBe(true);
  });

  it("cannot lock a card with no assignees", () => {
    ops.unassignCard(board, owner, cardId, "u_editor");
    expect(() => ops.setCardLock(board, owner, cardId, true)).toThrow("Assign someone");
  });

  it("locked card rejects edit/move/delete/checklist from non-assignees", () => {
    ops.setCardLock(board, owner, cardId, true);
    const colId = board.columns[0]!.id;
    const col2Id = board.columns[1]!.id;
    expect(() => ops.updateCard(board, editor2, cardId, { title: "hijack" })).toThrow("locked");
    expect(() => ops.moveCard(board, editor2, cardId, colId, col2Id, 0)).toThrow("locked");
    expect(() => ops.deleteCard(board, editor2, cardId)).toThrow("locked");
    expect(() => ops.addChecklistItem(board, editor2, cardId, "x")).toThrow("locked");
    expect(() => ops.updateCard(board, guest, cardId, { title: "guest edit" })).toThrow("locked");
  });

  it("assignees and the owner can still modify a locked card", () => {
    ops.setCardLock(board, owner, cardId, true);
    ops.updateCard(board, editor, cardId, { title: "mine to edit" });
    ops.updateCard(board, owner, cardId, { description: "owner override" });
    expect(board.cards[cardId]!.title).toBe("mine to edit");
    // Comments stay open for discussion even on locked cards.
    ops.commentOnCard(board, editor2, cardId, "can I help?");
    expect(board.cards[cardId]!.comments).toHaveLength(1);
  });

  it("unlocking follows the same permission rule", () => {
    ops.setCardLock(board, editor, cardId, true);
    expect(() => ops.setCardLock(board, editor2, cardId, false)).toThrow("owner or an assignee");
    ops.setCardLock(board, owner, cardId, false);
    expect(board.cards[cardId]!.locked).toBe(false);
  });
});

describe("membership lifecycle", () => {
  it("removing a member strips their assignments and unlocks orphaned cards", () => {
    ops.assignCard(board, owner, cardId, "u_editor");
    ops.setCardLock(board, owner, cardId, true);
    ops.removeMember(board, owner, "u_editor");
    const card = board.cards[cardId]!;
    expect(card.assignees).toEqual([]);
    expect(card.locked).toBe(false);
  });

  it("keeps the lock when other assignees remain", () => {
    ops.assignCard(board, owner, cardId, "u_editor");
    ops.assignCard(board, owner, cardId, "u_editor2");
    ops.setCardLock(board, owner, cardId, true);
    ops.removeMember(board, owner, "u_editor");
    const card = board.cards[cardId]!;
    expect(card.assignees).toEqual(["u_editor2"]);
    expect(card.locked).toBe(true);
  });
});

describe("normalizeBoard backfills assignment fields", () => {
  it("adds assignees/locked to cards stored before the feature existed", () => {
    const legacy = ops.defaultBoard("b_old", "Old");
    for (const card of Object.values(legacy.cards)) {
      delete (card as Partial<typeof card>).assignees;
      delete (card as Partial<typeof card>).locked;
    }
    const fixed = ops.normalizeBoard(legacy);
    for (const card of Object.values(fixed.cards)) {
      expect(card.assignees).toEqual([]);
      expect(card.locked).toBe(false);
    }
  });
});
