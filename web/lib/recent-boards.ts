export interface RecentBoard {
  id: string;
  name: string;
  visitedAt: number;
}

const KEY = "lb-recent-boards";
const MAX = 8;

export function getRecentBoards(): RecentBoard[] {
  if (typeof window === "undefined") return [];
  try {
    return JSON.parse(window.localStorage.getItem(KEY) || "[]") as RecentBoard[];
  } catch {
    return [];
  }
}

export function rememberBoard(id: string, name: string): void {
  const list = getRecentBoards().filter((b) => b.id !== id);
  list.unshift({ id, name, visitedAt: Date.now() });
  window.localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX)));
}
