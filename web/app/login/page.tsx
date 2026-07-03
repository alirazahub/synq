"use client";
import Link from "next/link";
import { Wordmark } from "../../components/Logo";
import { Suspense, useEffect, useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { login, register } from "../../lib/auth";
import { useAuth } from "../../hooks/useAuth";
import { ThemeToggle } from "../../components/ThemeToggle";
import { Bell, ClipboardList, MessageSquare, Video } from "lucide-react";

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const next = params.get("next") || "/";
  const { account, loading } = useAuth();

  const [mode, setMode] = useState<"login" | "register">(
    params.get("mode") === "register" ? "register" : "login"
  );
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Already signed in — nothing to do here.
  useEffect(() => {
    if (!loading && account) router.replace(next);
  }, [loading, account, next, router]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (mode === "register") {
        await register(name.trim(), email.trim(), password);
        router.push(next === "/" ? "/welcome" : next);
        return;
      }
      await login(email.trim(), password);
      router.push(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
      setBusy(false);
    }
  }

  const domain = email.includes("@") ? email.slice(email.lastIndexOf("@") + 1).toLowerCase() : null;

  return (
    <div className="home">
      <header className="topbar">
        <Link href="/" className="wordmark">
          <Wordmark />
        </Link>
        <ThemeToggle />
      </header>

      <main className="auth-main split">
        <div className="auth-pitch">
          <h1>
            {mode === "register" ? (
              <>
                Set up your <span className="accent">team workspace</span>
              </>
            ) : (
              <>
                Welcome <span className="accent">back</span>
              </>
            )}
          </h1>
          <ul className="auth-points">
            <li><ClipboardList size={15} /> Real-time kanban boards with roles and invites</li>
            <li><MessageSquare size={15} /> Org-wide messaging, reactions and file sharing</li>
            <li><Video size={15} /> Built-in video meetings</li>
            <li><Bell size={15} /> Live notifications on every page</li>
          </ul>
          <p className="muted-note">
            Your email domain becomes your organization — sign up with your work email to find your
            teammates automatically.
          </p>
        </div>

        <div className="panel auth-panel">
          <div className="auth-tabs">
            <button
              className={mode === "login" ? "auth-tab active" : "auth-tab"}
              onClick={() => setMode("login")}
            >
              Sign in
            </button>
            <button
              className={mode === "register" ? "auth-tab active" : "auth-tab"}
              onClick={() => setMode("register")}
            >
              Create account
            </button>
          </div>

          <form onSubmit={submit} className="stack">
            {mode === "register" && (
              <label className="field">
                <span className="field-label">Display name</span>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Ali Raza"
                  maxLength={40}
                  required
                  aria-label="Display name"
                />
              </label>
            )}
            <label className="field">
              <span className="field-label">Email</span>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@company.com"
                required
                aria-label="Email"
              />
              {mode === "register" && domain && (
                <span className="field-hint">
                  You'll join the <strong>@{domain}</strong> organization
                </span>
              )}
            </label>
            <label className="field">
              <span className="field-label">Password</span>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === "register" ? "Min 8 characters" : "Your password"}
                minLength={mode === "register" ? 8 : 1}
                required
                aria-label="Password"
              />
            </label>
            <button className="btn-primary" disabled={busy}>
              {busy ? "Working…" : mode === "register" ? "Create account & continue" : "Sign in"}
            </button>
          </form>

          {error && <p className="form-error">{error}</p>}

          <p className="muted-note">
            {mode === "register" ? (
              <>
                Already have an account?{" "}
                <button className="link-btn" onClick={() => setMode("login")}>
                  Sign in
                </button>
              </>
            ) : (
              <>
                New here?{" "}
                <button className="link-btn" onClick={() => setMode("register")}>
                  Create an account
                </button>{" "}
                — or open link-shared boards as a guest.
              </>
            )}
          </p>
        </div>
      </main>
    </div>
  );
}
