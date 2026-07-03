import { Fragment, type ReactNode } from "react";
import { Video } from "lucide-react";

/**
 * Slack-style message rendering, XSS-safe by construction: the input is never
 * injected as HTML — we only ever emit React elements.
 *
 * Supported: ```code blocks```, `inline code`, *bold*, _italic_, ~strike~,
 * > quotes, auto-linked URLs, and @mentions (matched against member names).
 */

const URL_RE = /(https?:\/\/[^\s<>]+)/g;

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Inline tokens inside one line of plain text (no URLs). */
function renderSpans(text: string, mentionRe: RegExp | null, key: number): ReactNode {
  // Order matters: code wins over bold/italic, mentions run on what's left.
  const parts = text.split(/(`[^`]+`|\*[^*\n]+\*|_[^_\n]+_|~[^~\n]+~)/g);
  return (
    <Fragment key={key}>
      {parts.map((part, i) => {
        if (part.length >= 2) {
          const inner = part.slice(1, -1);
          if (part.startsWith("`") && part.endsWith("`")) return <code key={i}>{inner}</code>;
          if (part.startsWith("*") && part.endsWith("*")) return <strong key={i}>{renderMentions(inner, mentionRe)}</strong>;
          if (part.startsWith("_") && part.endsWith("_")) return <em key={i}>{renderMentions(inner, mentionRe)}</em>;
          if (part.startsWith("~") && part.endsWith("~")) return <s key={i}>{renderMentions(inner, mentionRe)}</s>;
        }
        return <Fragment key={i}>{renderMentions(part, mentionRe)}</Fragment>;
      })}
    </Fragment>
  );
}

function renderMentions(text: string, mentionRe: RegExp | null): ReactNode {
  if (!mentionRe || !text.includes("@")) return text;
  const parts = text.split(mentionRe);
  if (parts.length === 1) return text;
  return parts.map((part, i) =>
    i % 2 === 1 ? (
      <span key={i} className="mention">
        @{part}
      </span>
    ) : (
      <Fragment key={i}>{part}</Fragment>
    )
  );
}

/** One line: URLs become links, the rest goes through inline formatting. */
function renderLine(line: string, mentionRe: RegExp | null, key: number): ReactNode {
  const parts = line.split(URL_RE);
  return (
    <Fragment key={key}>
      {parts.map((part, i) => {
        if (!/^https?:\/\//.test(part)) return renderSpans(part, mentionRe, i);
        // Meeting links render as a join button instead of a raw URL.
        if (/\/meet\/[a-z]{3}-[a-z]{4}-[a-z]{3}/.test(part)) {
          return (
            <a key={i} className="meet-join-link" href={part} target="_blank" rel="noreferrer noopener">
              <Video size={13} /> Join now
            </a>
          );
        }
        return (
          <a key={i} href={part} target="_blank" rel="noreferrer noopener">
            {part}
          </a>
        );
      })}
    </Fragment>
  );
}

export function renderMessage(text: string, memberNames: string[]): ReactNode {
  const names = memberNames.filter(Boolean).sort((a, b) => b.length - a.length);
  const mentionRe =
    names.length > 0
      ? new RegExp(`@(channel|here|${names.map(escapeRegExp).join("|")})`, "gi")
      : /@(channel|here)/gi;

  // ``` fences split the message into alternating text / code-block segments.
  const segments = text.split(/```/g);
  const out: ReactNode[] = [];
  segments.forEach((segment, si) => {
    if (si % 2 === 1) {
      out.push(<pre key={si}>{segment.replace(/^\n/, "").replace(/\n$/, "")}</pre>);
      return;
    }
    // Group consecutive "> " lines into a quote block.
    const lines = segment.split("\n");
    let quote: string[] = [];
    const flushQuote = (k: string) => {
      if (quote.length === 0) return;
      const q = quote;
      quote = [];
      out.push(
        <blockquote key={`${si}-q-${k}`}>
          {q.map((l, i) => (
            <Fragment key={i}>
              {i > 0 && <br />}
              {renderLine(l, mentionRe, i)}
            </Fragment>
          ))}
        </blockquote>
      );
    };
    lines.forEach((line, li) => {
      if (line.startsWith("> ") || line === ">") {
        quote.push(line.replace(/^> ?/, ""));
        return;
      }
      flushQuote(String(li));
      if (line === "" && li > 0 && li < lines.length - 1) {
        out.push(<br key={`${si}-br-${li}`} />);
        return;
      }
      if (line === "") return;
      out.push(
        <Fragment key={`${si}-l-${li}`}>
          {li > 0 && lines[li - 1] !== "" && <br />}
          {renderLine(line, mentionRe, li)}
        </Fragment>
      );
    });
    flushQuote("end");
  });
  return <>{out}</>;
}
