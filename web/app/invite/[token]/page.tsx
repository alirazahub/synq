"use client";
import Link from "next/link";
import { Wordmark } from "../../../components/Logo";
import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { SOCKET_URL } from "../../../lib/socket";
import { authHeaders, getToken } from "../../../lib/auth";
import { ThemeToggle } from "../../../components/ThemeToggle";

type Status =
  | { kind: "loading" }
  | { kind: "prompt"; boardName: string; role: string }
  | { kind: "error"; message: string };

export default function InvitePage() {
  const router = useRouter();
  const params = useParams<{ token: string }>();
  const token = params.token;
  const [status, setStatus] = useState<Status>({ kind: "loading" });
  const [joining, setJoining] = useState(false);

  useEffect(() => {
    if (!getToken()) {
      router.replace(`/login?next=/invite/${token}`);
      return;
    }
    fetch(`${SOCKET_URL}/api/invites/${token}`)
      .then(async (res) => {
        const data = (await res.json()) as { boardName?: string; role?: string; error?: string };
        if (!res.ok) throw new Error(data.error ?? "Invite not found");
        setStatus({ kind: "prompt", boardName: data.boardName!, role: data.role! });
      })
      .catch((err: unknown) =>
        setStatus({ kind: "error", message: err instanceof Error ? err.message : "Invite error" })
      );
  }, [token, router]);

  async function accept() {
    setJoining(true);
    try {
      const res = await fetch(`${SOCKET_URL}/api/invites/${token}/accept`, {
        method: "POST",
        headers: authHeaders(),
      });
      const data = (await res.json()) as { boardId?: string; error?: string };
      if (!res.ok || !data.boardId) throw new Error(data.error ?? "Could not join");
      router.replace(`/board/${data.boardId}`);
    } catch (err) {
      setStatus({ kind: "error", message: err instanceof Error ? err.message : "Could not join" });
      setJoining(false);
    }
  }

  return (
    <div className="home">
      <header className="topbar">
        <Link href="/" className="wordmark">
          <Wordmark />
        </Link>
        <ThemeToggle />
      </header>
      <main className="auth-main">
        <div className="panel auth-panel">
          {status.kind === "loading" && (
            <div className="board-loading">
              <div className="spinner" />
              <p>Checking invite…</p>
            </div>
          )}
          {status.kind === "prompt" && (
            <>
              <h2>Join “{status.boardName}”</h2>
              <p className="muted-note">
                This invite grants <strong>{status.role}</strong> access.
              </p>
              <div className="stack" style={{ marginTop: 16 }}>
                <button className="btn-primary" onClick={accept} disabled={joining}>
                  {joining ? "Joining…" : "Accept invite"}
                </button>
                <Link className="btn-secondary" style={{ textAlign: "center" }} href="/">
                  Not now
                </Link>
              </div>
            </>
          )}
          {status.kind === "error" && (
            <>
              <h2>Invite problem</h2>
              <p className="form-error">{status.message}</p>
              <Link className="btn-secondary" style={{ textAlign: "center", marginTop: 12 }} href="/">
                Back to home
              </Link>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
