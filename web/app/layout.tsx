import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "LiveBoard — real-time collaborative kanban",
  description:
    "Multiplayer kanban with live cursors, presence, undo/redo and activity feed. Socket.io + Redis + Postgres.",
};

// Applies the saved theme before first paint to avoid a flash of wrong theme.
const themeScript = `
try {
  const t = localStorage.getItem("lb-theme");
  if (t === "light") document.documentElement.dataset.theme = "light";
} catch {}
`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Sora:wght@400;600;700&family=IBM+Plex+Mono:wght@400;500&display=swap"
          rel="stylesheet"
        />
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
