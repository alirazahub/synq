export interface LocalUser {
  name: string;
  color: string;
}

const NAMES = ["Ada", "Linus", "Grace", "Alan", "Margaret", "Dennis", "Radia", "Ken"];
export const USER_COLORS = ["#22d3ee", "#a78bfa", "#fbbf24", "#fb7185", "#34d399"];
const KEY = "lb-user";

export function getIdentity(): LocalUser {
  if (typeof window === "undefined") return { name: "Guest", color: USER_COLORS[0]! };
  const saved = window.localStorage.getItem(KEY);
  if (saved) {
    try {
      const parsed = JSON.parse(saved) as LocalUser;
      if (parsed.name && parsed.color) return parsed;
    } catch {
      // fall through to regenerate
    }
  }
  const user: LocalUser = {
    name:
      NAMES[Math.floor(Math.random() * NAMES.length)] +
      "-" +
      Math.floor(Math.random() * 90 + 10),
    color: USER_COLORS[Math.floor(Math.random() * USER_COLORS.length)]!,
  };
  window.localStorage.setItem(KEY, JSON.stringify(user));
  return user;
}

export function saveIdentity(user: LocalUser): void {
  window.localStorage.setItem(KEY, JSON.stringify(user));
}
