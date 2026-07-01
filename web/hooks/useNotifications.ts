"use client";
import { useCallback, useEffect, useState } from "react";
import type { AppNotification } from "@liveboard/shared";
import { SOCKET_URL } from "../lib/socket";
import { authHeaders, getToken } from "../lib/auth";
import { getAppSocket } from "../lib/app-socket";

export function useNotifications() {
  const [items, setItems] = useState<AppNotification[]>([]);

  useEffect(() => {
    if (!getToken()) return;
    fetch(`${SOCKET_URL}/api/notifications`, { headers: authHeaders() })
      .then((res) => (res.ok ? res.json() : { notifications: [] }))
      .then((data: { notifications: AppNotification[] }) => setItems(data.notifications))
      .catch(() => {});

    const socket = getAppSocket();
    if (!socket) return;
    const onNew = (n: AppNotification) => setItems((cur) => [n, ...cur].slice(0, 50));
    socket.on("notify:new", onNew);
    return () => {
      socket.off("notify:new", onNew);
    };
  }, []);

  const markAllRead = useCallback(() => {
    setItems((cur) => cur.map((n) => ({ ...n, read: true })));
    fetch(`${SOCKET_URL}/api/notifications/read`, {
      method: "POST",
      headers: authHeaders(),
    }).catch(() => {});
  }, []);

  const unread = items.filter((n) => !n.read).length;
  return { items, unread, markAllRead };
}
