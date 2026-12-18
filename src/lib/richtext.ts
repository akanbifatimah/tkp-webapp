/**
 * Formatted text for announcements (review, 18 Dec 2026). A small, safe subset
 * written with a toolbar: headings ("# ", "## "), bullet ("- ") and numbered
 * ("1. ") lists, **bold**, *italic* and [links](https://…). It is stored as
 * text and drawn as React elements, so no HTML from a post ever reaches the page.
 * Plain text from before still reads as it did.
 */

export type Inline = { kind: "text" | "bold" | "italic"; text: string } | { kind: "link"; text: string; href: string };
export type Block = { kind: "h1" | "h2" | "p"; inlines: Inline[] } | { kind: "ul" | "ol"; items: Inline[][] };

/** Only web and email links. */
export const safeHref = (href: string) => (/^(https?:\/\/|mailto:)/i.test(href.trim()) ? href.trim() : null);

export function parseInline(s: string): Inline[] {
  const out: Inline[] = [];
  const re = /\*\*(.+?)\*\*|\*(.+?)\*|\[([^\]]+)\]\(([^)\s]+)\)/g;
  let last = 0;
  for (let m = re.exec(s); m; m = re.exec(s)) {
    if (m.index > last) out.push({ kind: "text", text: s.slice(last, m.index) });
    if (m[1] !== undefined) out.push({ kind: "bold", text: m[1] });
    else if (m[2] !== undefined) out.push({ kind: "italic", text: m[2] });
    else {
      const href = safeHref(m[4]!);
      out.push(href ? { kind: "link", text: m[3]!, href } : { kind: "text", text: m[0] });
    }
    last = m.index + m[0].length;
  }
  if (last < s.length) out.push({ kind: "text", text: s.slice(last) });
  return out;
}

export function parseRich(text: string): Block[] {
  const blocks: Block[] = [];
  let para: string[] = [];
  const flush = () => {
    if (para.length) blocks.push({ kind: "p", inlines: parseInline(para.join("\n")) });
    para = [];
  };
  for (const line of text.replace(/\r\n?/g, "\n").split("\n")) {
    const h = line.match(/^(#{1,2})\s+(.*)$/);
    const ul = line.match(/^\s*[-*]\s+(.*)$/);
    const ol = line.match(/^\s*\d+[.)]\s+(.*)$/);
    if (h) {
      flush();
      blocks.push({ kind: h[1]!.length === 1 ? "h1" : "h2", inlines: parseInline(h[2]!) });
    } else if (ul || ol) {
      flush();
      const kind = ul ? "ul" : "ol";
      const prev = blocks.at(-1);
      const item = parseInline((ul ?? ol)![1]!);
      if (prev && prev.kind === kind) prev.items.push(item);
      else blocks.push({ kind, items: [item] });
    } else if (!line.trim()) flush();
    else para.push(line);
  }
  flush();
  return blocks;
}

/** The words alone, for notifications, emails' preview line and search. */
export function plainText(text: string): string {
  return parseRich(text)
    .map((b) => ("items" in b ? b.items.map((i) => `• ${i.map((x) => x.text).join("")}`).join("\n") : b.inlines.map((x) => x.text).join("")))
    .join("\n")
    .trim();
}
