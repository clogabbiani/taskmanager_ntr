/**
 * Tiptap Mention node for TASKME (CLAUDE.md §3.3, §5.3).
 *  - Markdown: `@[Nome Cognome](user:<uuid>)`, read and written by the node
 *    itself (the stock Mention uses another syntax).
 *  - Typing `@` opens a list of the people who can read the project; arrows,
 *    Enter/Tab and Escape drive it, as does the mouse.
 * The list is plain DOM appended next to the editor, inside whatever dialog the
 * editor lives in: a portal to <body> would count as a click outside the sheet.
 */
import { mergeAttributes } from "@tiptap/react";
import Mention from "@tiptap/extension-mention";
import type { SuggestionKeyDownProps, SuggestionProps } from "@tiptap/suggestion";
import { initials } from "@/features/auth/initials";
import { it } from "@/i18n/it";
import { filterCandidates, matchMentionAtStart, serializeMention } from "./mention";

export type MentionCandidate = { id: string; display_name: string; email: string; avatar_url: string | null };

/** Live list of the people that can be mentioned (a ref: it changes while the editor lives). */
export type MentionSource = { readonly current: readonly MentionCandidate[] };

export const NO_MENTIONS: MentionSource = { current: [] };

export const MENTION_CLASS = "bg-primary/10 text-primary rounded px-1 py-0.5 font-medium whitespace-nowrap";

const TOKEN = "userMention";

type Props = SuggestionProps<MentionCandidate, { id: string; label: string }>;

/** The suggestion list: one instance per open `@`. */
function createList() {
  let root: HTMLDivElement | null = null;
  let props: Props | null = null;
  let selected = 0;

  const pick = (index: number) => {
    const item = props?.items[index];
    if (item && props) props.command({ id: item.id, label: item.display_name });
  };

  const place = () => {
    if (!root || !props) return;
    const host = root.parentElement;
    const rect = props.clientRect?.();
    if (!host || !rect) return;
    const box = host.getBoundingClientRect();
    const left = Math.max(0, Math.min(rect.left - box.left, box.width - root.offsetWidth));
    root.style.left = `${left}px`;
    root.style.top = `${rect.bottom - box.top + 4}px`;
  };

  const draw = () => {
    if (!root || !props) return;
    root.replaceChildren();
    if (props.items.length === 0) {
      const empty = document.createElement("p");
      empty.className = "text-muted-foreground px-2 py-1.5 text-sm";
      empty.textContent = it.mentions.empty;
      root.append(empty);
    }
    props.items.forEach((item, index) => {
      const option = document.createElement("button");
      option.type = "button";
      option.id = `mention-option-${index}`;
      option.setAttribute("role", "option");
      option.setAttribute("aria-selected", String(index === selected));
      option.dataset.testid = "mention-option";
      option.className =
        "flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm outline-none aria-selected:bg-accent aria-selected:text-accent-foreground";

      const avatar = document.createElement("span");
      avatar.setAttribute("aria-hidden", "true");
      avatar.className =
        "bg-muted text-muted-foreground flex size-6 shrink-0 items-center justify-center rounded-full text-[10px] font-medium";
      avatar.textContent = initials(item.display_name);

      const text = document.createElement("span");
      text.className = "flex min-w-0 flex-col";
      const name = document.createElement("span");
      name.className = "truncate";
      name.textContent = item.display_name;
      const email = document.createElement("span");
      email.className = "text-muted-foreground truncate text-xs";
      email.textContent = item.email;
      text.append(name, email);

      option.append(avatar, text);
      // mousedown, not click: the editor must keep the focus and the selection.
      option.addEventListener("mousedown", (event) => {
        event.preventDefault();
        pick(index);
      });
      option.addEventListener("mouseenter", () => {
        selected = index;
        root
          ?.querySelectorAll("[role=option]")
          .forEach((el, i) => el.setAttribute("aria-selected", String(i === index)));
      });
      root!.append(option);
    });
    place();
  };

  return {
    onStart(next: Props) {
      props = next;
      selected = 0;
      root = document.createElement("div");
      root.setAttribute("role", "listbox");
      root.setAttribute("aria-label", it.mentions.listLabel);
      root.dataset.testid = "mention-list";
      root.className =
        "bg-popover text-popover-foreground absolute z-50 max-h-64 w-64 max-w-full overflow-y-auto rounded-md border p-1 shadow-md";
      const host = next.editor.view.dom.parentElement ?? document.body;
      host.append(root);
      draw();
    },
    onUpdate(next: Props) {
      props = next;
      selected = Math.min(selected, Math.max(0, next.items.length - 1));
      draw();
    },
    onKeyDown({ event }: SuggestionKeyDownProps): boolean {
      if (!props) return false;
      const count = props.items.length;
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        if (count === 0) return true;
        selected = (selected + (event.key === "ArrowDown" ? 1 : count - 1)) % count;
        draw();
        root?.querySelector(`#mention-option-${selected}`)?.scrollIntoView({ block: "nearest" });
        return true;
      }
      if ((event.key === "Enter" && !event.ctrlKey && !event.metaKey) || event.key === "Tab") {
        if (count === 0) return false;
        pick(selected);
        return true;
      }
      // Escape closes the list (handled by the plugin); it must not also cancel the edit around it.
      if (event.key === "Escape") event.stopPropagation();
      return false;
    },
    onExit() {
      root?.remove();
      root = null;
      props = null;
    },
  };
}

/** The Mention node, bound to the people that can be mentioned. */
export function mentionExtension(source: MentionSource) {
  return Mention.extend({
    markdownTokenName: TOKEN,
    markdownTokenizer: {
      name: TOKEN,
      level: "inline",
      start: (src: string) => src.indexOf("@["),
      tokenize: (src: string) => {
        const match = matchMentionAtStart(src);
        return match ? { type: TOKEN, raw: match.raw, id: match.id, label: match.label } : undefined;
      },
    },
    parseMarkdown: (token) => ({ type: "mention", attrs: { id: token.id as string, label: token.label as string } }),
    renderMarkdown: (node) =>
      serializeMention({ id: String(node.attrs?.id ?? ""), label: String(node.attrs?.label ?? "") }),
  }).configure({
    HTMLAttributes: { class: MENTION_CLASS },
    renderText: ({ node }) => `@${node.attrs.label ?? it.mentions.unknown}`,
    renderHTML: ({ options, node }) => [
      "span",
      mergeAttributes(options.HTMLAttributes, { "data-mention": node.attrs.id }),
      `@${node.attrs.label ?? it.mentions.unknown}`,
    ],
    suggestion: {
      char: "@",
      items: ({ query }) => filterCandidates(source.current, query),
      render: createList,
    },
  });
}
