"use client";
import { useCallback, useEffect, useState } from "react";
import type { Account } from "@liveboard/shared";
import { clearToken, fetchMe } from "../lib/auth";
import { resetAppSocket } from "../lib/app-socket";

export function useAuth() {
  const [account, setAccount] = useState<Account | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    fetchMe().then((acc) => {
      if (alive) {
        setAccount(acc);
        setLoading(false);
      }
    });
    return () => {
      alive = false;
    };
  }, []);

  const logout = useCallback(() => {
    clearToken();
    resetAppSocket();
    setAccount(null);
    window.location.href = "/";
  }, []);

  return { account, loading, logout, setAccount };
}
