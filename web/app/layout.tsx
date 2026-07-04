import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Analytics } from "@vercel/analytics/next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Synq — your team, in sync",
  description:
    "Boards, chat, meetings and a calendar in one real-time workspace. Live cursors, presence, undo/redo — Socket.io + Redis + Postgres.",
};

// Applies the saved theme before first paint to avoid a flash of wrong theme.
const themeScript = `
try {
  const t = localStorage.getItem("lb-theme");
  if (t === "light") document.documentElement.dataset.theme = "light";
} catch {}
`;

export default function RootLayout({ children }: { children: ReactNode }) {
  // suppressHydrationWarning: the pre-paint theme script above legitimately
  // adds data-theme to <html> before React hydrates. The suppression only
  // applies to this element's attributes, not the whole tree.
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Sora:wght@400;600;700&family=IBM+Plex+Mono:wght@400;500&display=swap"
          rel="stylesheet"
        />
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
        {children}
        <Analytics />
      </body>
    </html>
  );
}
