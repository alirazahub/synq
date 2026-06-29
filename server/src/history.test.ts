import { describe, it, expect } from "vitest";
import { BoardHistory } from "./history.js";
import { defaultBoard } from "./board-ops.js";

describe("BoardHistory", () => {
  it("undoes back to the recorded snapshot with a monotonic version", () => {
    const h = new BoardHistory();
    const board = defaultBoard("b1", "Board");

    h.record("b1", board);
    board.name = "Changed";
    board.version += 1;

    const restored = h.undo("b1", board);
    expect(restored).not.toBeNull();
    expect(restored!.name).toBe("Board");
    expect(restored!.version).toBeGreaterThan(board.version - 1);
  });

  it("redo restores the undone state", () => {
    const h = new BoardHistory();
    const board = defaultBoard("b1", "Board");

    h.record("b1", board);
    const mutated = structuredClone(board);
    mutated.name = "Changed";
    mutated.version += 1;

    const undone = h.undo("b1", mutated)!;
    const redone = h.redo("b1", undone)!;
    expect(redone.name).toBe("Changed");
  });

  it("a new mutation clears the redo stack", () => {
    const h = new BoardHistory();
    const board = defaultBoard("b1", "Board");
    h.record("b1", board);
    h.undo("b1", board);
    expect(h.canRedo("b1")).toBe(true);
    h.record("b1", board);
    expect(h.canRedo("b1")).toBe(false);
  });

  it("returns null when there is nothing to undo", () => {
    const h = new BoardHistory();
    expect(h.undo("empty", defaultBoard("empty", "x"))).toBeNull();
  });
});
