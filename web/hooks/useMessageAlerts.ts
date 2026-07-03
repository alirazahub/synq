"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Account, AppNotification, DirectMessage } from "@liveboard/shared";
import { SOCKET_URL } from "../lib/socket";
import { authHeaders, getToken } from "../lib/auth";
import { getAppSocket } from "../lib/app-socket";
import { getActiveConv, playPing } from "../lib/chat-alerts";

export interface MessageToast {
  id: string;
  convId: string;
  author: string;
  text: string;
}

const TOAST_TTL_MS = 6000;

/**
 * Global chat alerts, mounted once via the SideRail so they work on every
 * page: unread badge total, in-app toasts, a ping sound, and desktop
 * notifications when the tab is hidden.
 */
export function useMessageAlerts(account: Account | null) {
  const [msgUnread, setMsgUnread] = useState(0);
  const [toasts, setToasts] = useState<MessageToast[]>([]);
  const accountId = account?.id ?? null;
  const timers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  const refreshUnread = useCallback(() => {
    if (!getToken()) return;
    fetch(`${SOCKET_URL}/api/conversations`, { headers: authHeaders() })
      .then((r) => (r.ok ? r.json() : { unread: {} }))
      .then((d: { unread?: Record<string, number> }) =>
        setMsgUnread(Object.values(d.unread ?? {}).reduce((a, b) => a + b, 0))
      )
      .catch(() => {});
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((cur) => cur.filter((t) => t.id !== id));
    const timer = timers.current.get(id);
    if (timer) clearTimeout(timer);
    timers.current.delete(id);
  }, []);

  useEffect(() => {
    if (!accountId) return;
    refreshUnread();
    window.addEventListener("lb:unread-refresh", refreshUnread);

    // Ask for desktop notification permission once
    if (typeof Notification !== "undefined" && Notification.permission === "default") {
      void Notification.requestPermission().catch(() => {});
    }

    const socket = getAppSocket();
    if (!socket) return () => window.removeEventListener("lb:unread-refresh", refreshUnread);

    const onDm = (m: DirectMessage) => {
      // Ignore my own messages, thread replies, and the conversation on screen
      if (m.authorId === accountId || m.parentId || m.convId === getActiveConv()) return;

      setMsgUnread((n) => n + 1);
      playPing();

      const body = m.text || "Sent an attachment";

      // In-app toast — skip on the messages page where the sidebar already lights up
      if (window.location.pathname !== "/messages") {
        const toast: MessageToast = { id: m.id, convId: m.convId, author: m.authorName, text: body };
        setToasts((cur) => [...cur.slice(-2), toast]);
        timers.current.set(m.id, setTimeout(() => dismissToast(m.id), TOAST_TTL_MS));
      }

      // Desktop notification — only when the tab isn't visible
      if (
        typeof Notification !== "undefined" &&
        Notification.permission === "granted" &&
        document.visibilityState === "hidden"
      ) {
        try {
          const n = new Notification(`New message from ${m.authorName}`, {
            body: body.slice(0, 120),
            tag: m.convId,
          });
          n.onclick = () => {
            window.focus();
            window.location.href = `/messages?c=${m.convId}`;
          };
        } catch {
          // some browsers require a service worker — badge and toast still cover it
        }
      }
    };

    // Thread replies and reactions never arrive through the dm:new path above
    // (replies carry parentId, reactions aren't messages), so alert on their
    // targeted notifications instead.
    const onNotify = (n: AppNotification) => {
      if (n.type !== "chat.reply" && n.type !== "chat.reaction") return;
      const convId = new URLSearchParams(n.link.split("?")[1] ?? "").get("c");
      if (convId && convId === getActiveConv()) return; // already watching it

      playPing();

      if (window.location.pathname !== "/messages") {
        const toast: MessageToast = {
          id: n.id,
          convId: convId ?? "",
          author: n.title,
          text: n.body,
        };
        setToasts((cur) => [...cur.slice(-2), toast]);
        timers.current.set(n.id, setTimeout(() => dismissToast(n.id), TOAST_TTL_MS));
      }

      if (
        typeof Notification !== "undefined" &&
        Notification.permission === "granted" &&
        document.visibilityState === "hidden"
      ) {
        try {
          const desktop = new Notification(n.title, { body: n.body.slice(0, 120), tag: n.id });
          desktop.onclick = () => {
            window.focus();
            window.location.href = n.link;
          };
        } catch {
          // service-worker-only browsers — toast and bell still cover it
        }
      }
    };

    socket.on("dm:new", onDm);
    socket.on("notify:new", onNotify);
    return () => {
      socket.off("dm:new", onDm);
      socket.off("notify:new", onNotify);
      window.removeEventListener("lb:unread-refresh", refreshUnread);
    };
  }, [accountId, refreshUnread, dismissToast]);

  return { msgUnread, toasts, dismissToast };
}
