import { describe, it, expect, beforeEach } from "vitest";
import type { Board } from "@liveboard/shared";
import * as ops from "./board-ops.js";

const actor = { name: "Tester", color: "#22d3ee" };

let board: Board;
let cardId: string;
beforeEach(() => {
  board = ops.defaultBoard("b_test", "Test board");
  cardId = board.columns[0]!.cardIds[0]!;
});

describe("checklists", () => {
  it("adds, toggles and removes items", () => {
    ops.addChecklistItem(board, actor, cardId, "Write tests");
    ops.addChecklistItem(board, actor, cardId, "Ship it");
    const card = board.cards[cardId]!;
    expect(card.checklist).toHaveLength(2);
    expect(card.checklist[0]!.done).toBe(false);

    ops.toggleChecklistItem(board, actor, cardId, card.checklist[0]!.id);
    expect(card.checklist[0]!.done).toBe(true);
    ops.toggleChecklistItem(board, actor, cardId, card.checklist[0]!.id);
    expect(card.checklist[0]!.done).toBe(false);

    ops.removeChecklistItem(board, actor, cardId, card.checklist[0]!.id);
    expect(card.checklist).toHaveLength(1);
    expect(card.checklist[0]!.text).toBe("Ship it");
  });

  it("throws for unknown cards and items", () => {
    expect(() => ops.addChecklistItem(board, actor, "ghost", "x")).toThrow(ops.OpError);
    expect(() => ops.toggleChecklistItem(board, actor, cardId, "ghost")).toThrow(ops.OpError);
    expect(() => ops.removeChecklistItem(board, actor, cardId, "ghost")).toThrow(ops.OpError);
  });

  it("caps the checklist at 30 items", () => {
    for (let i = 0; i < 30; i++) ops.addChecklistItem(board, actor, cardId, `item ${i}`);
    expect(() => ops.addChecklistItem(board, actor, cardId, "one too many")).toThrow("full");
  });
});

describe("WIP limits", () => {
  it("sets and clears a column limit", () => {
    const col = board.columns[0]!;
    ops.setWipLimit(board, actor, col.id, 3);
    expect(col.wipLimit).toBe(3);
    ops.setWipLimit(board, actor, col.id, null);
    expect(col.wipLimit).toBeNull();
  });
});

describe("templates", () => {
  it("sprint template has five empty columns", () => {
    const b = ops.defaultBoard("b2", "Sprint", undefined, "none", "sprint");
    expect(b.columns.map((c) => c.title)).toEqual([
      "Backlog",
      "Sprint",
      "In progress",
      "Review",
      "Done",
    ]);
    expect(Object.keys(b.cards)).toHaveLength(0);
  });

  it("retro and blank templates", () => {
    expect(ops.defaultBoard("b3", "R", undefined, "none", "retro").columns).toHaveLength(3);
    expect(ops.defaultBoard("b4", "B", undefined, "none", "blank").columns).toHaveLength(1);
  });

  it("kanban template keeps seed cards", () => {
    const b = ops.defaultBoard("b5", "K", undefined, "none", "kanban");
    expect(Object.keys(b.cards)).toHaveLength(3);
  });
});

describe("normalizeBoard", () => {
  it("backfills fields missing from older stored boards", () => {
    const legacy = ops.defaultBoard("b6", "Old");
    // Simulate a board persisted before these fields existed
    for (const col of legacy.columns) delete (col as Partial<typeof col>).wipLimit;
    for (const card of Object.values(legacy.cards))
      delete (card as Partial<typeof card>).checklist;

    const fixed = ops.normalizeBoard(legacy);
    expect(fixed.columns.every((c) => c.wipLimit === null)).toBe(true);
    expect(Object.values(fixed.cards).every((c) => Array.isArray(c.checklist))).toBe(true);
  });
});
