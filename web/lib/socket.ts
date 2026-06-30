import { io, type Socket } from "socket.io-client";
import type { ClientToServerEvents, ServerToClientEvents } from "@liveboard/shared";

export type AppSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

export const SOCKET_URL = process.env.NEXT_PUBLIC_SOCKET_URL || "http://localhost:4000";

export function createSocket(token?: string | null): AppSocket {
  return io(SOCKET_URL, {
    transports: ["websocket", "polling"],
    reconnectionDelay: 500,
    reconnectionDelayMax: 5000,
    auth: token ? { token } : {},
  });
}
