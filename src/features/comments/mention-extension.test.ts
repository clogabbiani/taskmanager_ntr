import { MarkdownManager } from "@tiptap/markdown";
import type { JSONContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { describe, expect, it } from "vitest";
import { mentionExtension, NO_MENTIONS } from "./mention-extension";

const EDO = "11111111-2222-3333-4444-555555555555";

/** Same extensions as the editors (see editorExtensions in description-editor.tsx). */
const manager = new MarkdownManager({
  extensions: [StarterKit.configure({ heading: { levels: [1, 2, 3] } }), mentionExtension(NO_MENTIONS)],
});

type Node = { type: string; attrs?: Record<string, unknown>; text?: string; marks?: unknown[]; content?: Node[] };

const flat = (node: Node): Node[] => [node, ...(node.content ?? []).flatMap(flat)];

describe("mention node and Markdown", () => {
  it("parses @[Nome](user:id) into a mention node, not into a link", () => {
    const doc = manager.parse(`Ciao @[Edoardo Salamone](user:${EDO}), vedi [la guida](https://example.org).`) as Node;
    const nodes = flat(doc);
    expect(nodes.filter((n) => n.type === "mention")).toEqual([
      { type: "mention", attrs: expect.objectContaining({ id: EDO, label: "Edoardo Salamone" }) },
    ]);
    const linked = nodes.filter((n) => n.type === "text" && n.marks?.length);
    expect(linked.map((n) => n.text)).toEqual(["la guida"]);
  });

  it("writes the node back in the storage format", () => {
    const source = `Ciao @[Edoardo Salamone](user:${EDO}), a domani.`;
    expect(manager.serialize(manager.parse(source)).trim()).toBe(source);
  });

  it("round-trips several mentions inside formatting and lists", () => {
    const source = [`- **Urgente** per @[Edoardo Salamone](user:${EDO})`, `- poi @[Edo](user:${EDO}) conferma`].join(
      "\n",
    );
    const doc = manager.parse(source) as Node;
    expect(flat(doc).filter((n) => n.type === "mention")).toHaveLength(2);
    expect(manager.serialize(doc as JSONContent).trim()).toBe(source);
  });

  it("keeps the app link of a pasted file (relative address)", () => {
    const source = "Vedi [schema.png](/api/attachments/11111111-2222-3333-4444-555555555555) qui";
    expect(manager.serialize(manager.parse(source)).trim()).toBe(source);
  });

  it("leaves text that only looks like a mention alone", () => {
    const doc = manager.parse("Scrivi a @edoardo o a x@[y].") as Node;
    expect(flat(doc).some((n) => n.type === "mention")).toBe(false);
  });
});
