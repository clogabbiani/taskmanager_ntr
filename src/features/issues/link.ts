/** Link targets accepted by the description editor. */
const ALLOWED_PROTOCOLS = ["http:", "https:", "mailto:"];

/**
 * Normalises what the user typed in the link popover: adds https:// when the
 * scheme is missing and rejects anything that is not http, https or mailto.
 */
export function normaliseLinkUrl(raw: string): string | null {
  const value = raw.trim();
  if (!value || /\s/.test(value)) return null;
  const candidate = /^[a-z][a-z0-9+.-]*:/i.test(value) ? value : `https://${value}`;
  try {
    const url = new URL(candidate);
    if (!ALLOWED_PROTOCOLS.includes(url.protocol)) return null;
    if (url.protocol !== "mailto:" && !url.hostname.includes(".") && url.hostname !== "localhost") return null;
    return candidate;
  } catch {
    return null;
  }
}
