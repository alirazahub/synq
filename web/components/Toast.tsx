"use client";
import { useEffect } from "react";

export function Toast({
  message,
  kind = "error",
  onDismiss,
}: {
  message: string;
  kind?: "error" | "info";
  onDismiss: () => void;
}) {
  useEffect(() => {
    const t = setTimeout(onDismiss, 4000);
    return () => clearTimeout(t);
  }, [message, onDismiss]);

  return (
    <div className={`toast toast-${kind}`} role="alert">
      {message}
      <button onClick={onDismiss} aria-label="Dismiss">
        ×
      </button>
    </div>
  );
}
