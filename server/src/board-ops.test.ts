import { describe, it, expect, beforeEach } from "vitest";
import type { Board } from "@liveboard/shared";
import * as ops from "./board-ops.js";

const actor = { name: "Tester", color: "#22d3ee" };

let board: Board;
beforeEach(() => {
  board = ops.defaultBoard("b_test", "Test board");
});

function firstColumn() {
  return board.columns[0]!;
}

describe("defaultBoard", () => {
  it("creates three columns with seed cards", () => {
    expect(board.columns).toHaveLength(3);
    expect(Object.keys(board.cards)).toHaveLength(3);
    expect(board.version).toBe(0);
  });
});

describe("createCard", () => {
  it("adds a card to the target column and bumps version", () => {
    const col = firstColumn();
    const before = col.cardIds.length;
    ops.createCard(board, actor, col.id, "New task");
    expect(col.cardIds.length).toBe(before + 1);
    expect(board.version).toBe(1);
    const created = board.cards[col.cardIds[col.cardIds.length - 1]!]!;
    expect(created.title).toBe("New task");
    expect(created.createdBy).toBe("Tester");
  });

  it("throws for a missing column", () => {
    expect(() => ops.createCard(board, actor, "nope", "x")).toThrow(ops.OpError);
  });

  it("records an activity entry", () => {
    ops.createCard(board, actor, firstColumn().id, "Task");
    expect(board.activity[0]!.type).toBe("card.created");
    expect(board.activity[0]!.actor).toBe("Tester");
  });
});

describe("moveCard", () => {
  it("moves a card between columns at a precise index", () => {
    const [src, dst] = [board.columns[0]!, board.columns[2]!];
    const cardId = src.cardIds[0]!;
    ops.moveCard(board, actor, cardId, src.id, dst.id, 0);
    expect(src.cardIds).not.toContain(cardId);
    expect(dst.cardIds[0]).toBe(cardId);
  });

  it("reorders within the same column", () => {
    const col = firstColumn();
    const [a, b] = [col.cardIds[0]!, col.cardIds[1]!];
    ops.moveCard(board, actor, a, col.id, col.id, 1);
    expect(col.cardIds[0]).toBe(b);
    expect(col.cardIds[1]).toBe(a);
  });

  it("rejects a stale move (card already moved away)", () => {
    const [src, dst] = [board.columns[0]!, board.columns[1]!];
    const cardId = src.cardIds[0]!;
    ops.moveCard(board, actor, cardId, src.id, dst.id, 0);
    expect(() => ops.moveCard(board, actor, cardId, src.id, dst.id, 0)).toThrow("no longer");
  });

  it("clamps an out-of-range index to the end", () => {
    const [src, dst] = [board.columns[0]!, board.columns[1]!];
    const cardId = src.cardIds[0]!;
    ops.moveCard(board, actor, cardId, src.id, dst.id, 999);
    expect(dst.cardIds[dst.cardIds.length - 1]).toBe(cardId);
  });
});

describe("updateCard", () => {
  it("applies a partial patch and touches updatedAt", () => {
    const cardId = firstColumn().cardIds[0]!;
    const before = board.cards[cardId]!.updatedAt;
    ops.updateCard(board, actor, cardId, {
      title: "Renamed",
      priority: "urgent",
      labels: ["backend"],
    });
    const card = board.cards[cardId]!;
    expect(card.title).toBe("Renamed");
    expect(card.priority).toBe("urgent");
    expect(card.labels).toEqual(["backend"]);
    expect(card.updatedAt).toBeGreaterThanOrEqual(before);
  });

  it("throws for an unknown card", () => {
    expect(() => ops.updateCard(board, actor, "ghost", { title: "x" })).toThrow(ops.OpError);
  });
});

describe("deleteCard", () => {
  it("removes the card from the map and every column", () => {
    const cardId = firstColumn().cardIds[0]!;
    ops.deleteCard(board, actor, cardId);
    expect(board.cards[cardId]).toBeUndefined();
    for (const col of board.columns) expect(col.cardIds).not.toContain(cardId);
  });
});

describe("comments", () => {
  it("appends a comment with author info", () => {
    const cardId = firstColumn().cardIds[0]!;
    ops.commentOnCard(board, actor, cardId, "Looks good");
    const card = board.cards[cardId]!;
    expect(card.comments).toHaveLength(1);
    expect(card.comments[0]!.author).toBe("Tester");
    expect(card.comments[0]!.text).toBe("Looks good");
  });
});

describe("columns", () => {
  it("creates, renames, moves and deletes a column", () => {
    ops.createColumn(board, actor, "Review");
    expect(board.columns).toHaveLength(4);
    const col = board.columns[3]!;

    ops.renameColumn(board, actor, col.id, "QA Review");
    expect(board.columns[3]!.title).toBe("QA Review");

    ops.moveColumn(board, actor, col.id, 0);
    expect(board.columns[0]!.id).toBe(col.id);

    ops.deleteColumn(board, actor, col.id);
    expect(board.columns.find((c) => c.id === col.id)).toBeUndefined();
  });

  it("deleting a column also deletes its cards", () => {
    const col = firstColumn();
    const ids = [...col.cardIds];
    ops.deleteColumn(board, actor, col.id);
    for (const id of ids) expect(board.cards[id]).toBeUndefined();
  });

  it("refuses to delete the last column", () => {
    while (board.columns.length > 1) {
      ops.deleteColumn(board, actor, board.columns[board.columns.length - 1]!.id);
    }
    expect(() => ops.deleteColumn(board, actor, board.columns[0]!.id)).toThrow("at least one");
  });
});

describe("activity log", () => {
  it("is capped and newest-first", () => {
    const col = firstColumn();
    for (let i = 0; i < 70; i++) ops.createCard(board, actor, col.id, `Card ${i}`);
    expect(board.activity.length).toBeLessThanOrEqual(60);
    expect(board.activity[0]!.message).toContain("Card 69");
  });
});
