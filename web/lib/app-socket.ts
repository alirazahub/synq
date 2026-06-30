import { createSocket, type AppSocket } from "./socket";
import { getToken } from "./auth";

/**
 * One shared account-level socket per tab for notifications, DMs and group
 * chats. Board pages open their own board socket; this one carries only the
 * personal `user:<id>` room traffic.
 */
let socket: AppSocket | null = null;
let socketToken: string | null = null;

export function getAppSocket(): AppSocket | null {
  const token = getToken();
  if (!token) return null;
  if (!socket || socketToken !== token) {
    socket?.disconnect();
    socket = createSocket(token);
    socketToken = token;
  }
  return socket;
}

/** Drop the personal socket (e.g. on sign-out) so no stale-token connection lingers. */
export function resetAppSocket(): void {
  socket?.disconnect();
  socket = null;
  socketToken = null;
}
