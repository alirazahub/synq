import type { Board } from "@liveboard/shared";

const MAX_HISTORY = 30;

interface Stacks {
  undo: Board[];
  redo: Board[];
}

/**
 * Per-board undo/redo via snapshot ring buffers.
 * The server is authoritative, so snapshot-based history is race-free:
 * an undo simply becomes the next authoritative state broadcast to everyone.
 */
export class BoardHistory {
  private stacks = new Map<string, Stacks>();

  private forBoard(boardId: string): Stacks {
    let s = this.stacks.get(boardId);
    if (!s) {
      s = { undo: [], redo: [] };
      this.stacks.set(boardId, s);
    }
    return s;
  }

  /** Call BEFORE applying a mutation, with the pre-mutation state. */
  record(boardId: string, snapshot: Board): void {
    const s = this.forBoard(boardId);
    s.undo.push(structuredClone(snapshot));
    if (s.undo.length > MAX_HISTORY) s.undo.shift();
    s.redo.length = 0;
  }

  undo(boardId: string, current: Board): Board | null {
    const s = this.forBoard(boardId);
    const prev = s.undo.pop();
    if (!prev) return null;
    s.redo.push(structuredClone(current));
    // Keep the version monotonic so clients never see it go backwards.
    prev.version = current.version + 1;
    return prev;
  }

  redo(boardId: string, current: Board): Board | null {
    const s = this.forBoard(boardId);
    const next = s.redo.pop();
    if (!next) return null;
    s.undo.push(structuredClone(current));
    next.version = current.version + 1;
    return next;
  }

  canUndo(boardId: string): boolean {
    return (this.stacks.get(boardId)?.undo.length ?? 0) > 0;
  }
  canRedo(boardId: string): boolean {
    return (this.stacks.get(boardId)?.redo.length ?? 0) > 0;
  }

  drop(boardId: string): void {
    this.stacks.delete(boardId);
  }
}
