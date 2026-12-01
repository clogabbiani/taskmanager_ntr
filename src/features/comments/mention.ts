/**
 * Mentions in Markdown (CLAUDE.md §3.3): `@[Nome Cognome](user:<uuid>)`.
 * Pure helpers shared by the editor (Tiptap node), the server actions (who was
 * mentioned) and the tests.
 */

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
/** The label may hold escaped brackets (`\]`), never a line break. */
const LABEL = "((?:\\\\.|[^\\]\\\\\\n])+)";

const MENTION_SOURCE = `@\\[${LABEL}\\]\\(user:(${UUID})\\)`;

/** Global matcher: a new RegExp per call, so `lastIndex` is never shared. */
export const mentionPattern = () => new RegExp(MENTION_SOURCE, "gi");

/** Matches a mention at the very start of the text (Markdown tokenizer). */
const MENTION_AT_START = new RegExp(`^${MENTION_SOURCE}`, "i");

export type Mention = { id: string; label: string };

const escapeLabel = (label: string) => label.replace(/[\\[\]]/g, "\\$&").replace(/\s+/g, " ");
const unescapeLabel = (label: string) => label.replace(/\\([\\[\]])/g, "$1");

/** `{ id, label }` → `@[label](user:id)`. */
export function serializeMention({ id, label }: Mention): string {
  return `@[${escapeLabel(label.trim() || id)}](user:${id.toLowerCase()})`;
}

/** Mention at the start of `src`, with the raw text it spans. */
export function matchMentionAtStart(src: string): (Mention & { raw: string }) | null {
  const match = MENTION_AT_START.exec(src);
  if (!match) return null;
  return { raw: match[0], label: unescapeLabel(match[1]!), id: match[2]!.toLowerCase() };
}

/** Every mention of the text, in order (duplicates included). */
export function parseMentions(markdown: string | null | undefined): Mention[] {
  if (!markdown) return [];
  return [...markdown.matchAll(mentionPattern())].map((m) => ({
    label: unescapeLabel(m[1]!),
    id: m[2]!.toLowerCase(),
  }));
}

/** Ids of the users mentioned in the text, each once, in order of appearance. */
export function mentionedUserIds(markdown: string | null | undefined): string[] {
  return [...new Set(parseMentions(markdown).map((m) => m.id))];
}

/** Users mentioned in `next` that were not in `previous` (an edit notifies only the new ones). */
export function newlyMentioned(previous: string | null | undefined, next: string | null | undefined): string[] {
  const before = new Set(mentionedUserIds(previous));
  return mentionedUserIds(next).filter((id) => !before.has(id));
}

/** Members whose name or email matches the text typed after `@` (accents and case ignored). */
export function filterCandidates<T extends { display_name: string; email: string }>(
  candidates: readonly T[],
  query: string,
  limit = 8,
): T[] {
  const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const q = fold(query.trim());
  if (!q) return candidates.slice(0, limit);
  const starts: T[] = [];
  const contains: T[] = [];
  for (const candidate of candidates) {
    const name = fold(candidate.display_name);
    if (name.startsWith(q) || name.split(/\s+/).some((word) => word.startsWith(q))) starts.push(candidate);
    else if (name.includes(q) || fold(candidate.email).includes(q)) contains.push(candidate);
  }
  return [...starts, ...contains].slice(0, limit);
}
