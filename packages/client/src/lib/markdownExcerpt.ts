/**
 * The beginning of a Markdown note as plain text, its paragraphs joined by a space and its marks removed, for a short
 * line under a row; empty when the note has no text.
 */
export function markdownExcerpt(markdown: string, length = 280): string {
  const parts: string[] = [];
  let size = 0;
  for (const line of markdown.split(/\r?\n/)) {
    const text = line
      .replace(/^\s*:{2,}.*$/, "")
      .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
      .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/<[^>]+>/g, "")
      .replace(/^\s*(?:#{1,6}\s+|>\s*|[-*+]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+)+/, "")
      .replace(/\*\*|__|~~|`/g, "")
      .replace(/(^|[\s(])[*_](?=\S)/g, "$1")
      .replace(/(\S)[*_](?=[\s).,;:!?]|$)/g, "$1")
      .replace(/\s+/g, " ")
      .trim();
    if (!text || /^[-*_=|:\s]+$/.test(text)) continue;
    parts.push(text);
    size += text.length + 1;
    if (size >= length) break;
  }
  const excerpt = parts.join(" ");
  return excerpt.length > length ? `${excerpt.slice(0, length).trimEnd()}…` : excerpt;
}
