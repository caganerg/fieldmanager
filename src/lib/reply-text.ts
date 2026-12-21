/**
 * The little of Markdown the models write into a chat answer, whatever they are
 * asked: bold, the odd heading, bullets. The dialog used to print it as it came,
 * asterisks and all.
 *
 * Read into plain data that React draws as text, so nothing in a reply is ever
 * treated as HTML. Anything not recognised stays as it was written; a reply is
 * never shortened by failing to parse.
 */

export interface ReplySpan {
  text: string;
  strong: boolean;
}

export interface ReplyLine {
  /** "•" or "1." for a list item; empty for ordinary text. */
  marker: string;
  /** How deep a list item is nested, from 0. */
  depth: number;
  spans: ReplySpan[];
}

const MAX_DEPTH = 3;

function readSpans(text: string, allStrong: boolean): ReplySpan[] {
  const spans: ReplySpan[] = [];
  const push = (part: string, strong: boolean) => {
    // Single emphasis marks around a word: the words are kept, the marks are
    // not. "2 * 3 * 4" has spaces inside them and is left alone.
    const clean = part.replace(/(^|[\s(])[*_](?=\S)([^*_]*\S)[*_](?=$|[\s).,;:!?])/g, "$1$2");
    if (clean !== "") spans.push({ text: clean, strong });
  };
  let from = 0;
  for (const match of text.matchAll(/\*\*(?=\S)(.+?)(?<=\S)\*\*/g)) {
    push(text.slice(from, match.index), allStrong);
    push(match[1], true);
    from = match.index + match[0].length;
  }
  push(text.slice(from), allStrong);
  return spans;
}

export function parseReply(reply: string): ReplyLine[] {
  return reply.split("\n").map((line) => {
    const heading = /^\s{0,3}#{1,6}\s+(.*)$/.exec(line);
    if (heading) return { marker: "", depth: 0, spans: readSpans(heading[1], true) };

    const item = /^(\s*)(?:[-*•]|(\d{1,2}[.)]))\s+(.*)$/.exec(line);
    if (item) {
      const depth = Math.min(Math.floor(item[1].replace(/\t/g, "  ").length / 2), MAX_DEPTH);
      return { marker: item[2] ?? "•", depth, spans: readSpans(item[3], false) };
    }
    return { marker: "", depth: 0, spans: readSpans(line, false) };
  });
}
