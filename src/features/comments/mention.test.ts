import { describe, expect, it } from "vitest";
import { markdownToPlainText } from "@/lib/markdown";
import {
  filterCandidates,
  matchMentionAtStart,
  mentionedUserIds,
  newlyMentioned,
  parseMentions,
  serializeMention,
} from "./mention";

const EDO = "11111111-2222-3333-4444-555555555555";
const NIC = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";

describe("serializeMention", () => {
  it("writes the format of CLAUDE.md §3.3", () => {
    expect(serializeMention({ id: EDO, label: "Edoardo Salamone" })).toBe(`@[Edoardo Salamone](user:${EDO})`);
  });

  it("escapes brackets and collapses white space in the name", () => {
    const md = serializeMention({ id: EDO, label: "Team [R&D]\n Lead" });
    expect(md).toBe(`@[Team \\[R&D\\] Lead](user:${EDO})`);
    expect(parseMentions(md)).toEqual([{ id: EDO, label: "Team [R&D] Lead" }]);
  });

  it("falls back to the id when the name is empty and lowercases the id", () => {
    expect(serializeMention({ id: EDO.toUpperCase(), label: " " })).toBe(`@[${EDO.toUpperCase()}](user:${EDO})`);
  });
});

describe("parseMentions", () => {
  it("finds every mention in order, duplicates included", () => {
    const md = `Ciao @[Edoardo Salamone](user:${EDO}), senti @[Nicola Ferrante](user:${NIC}) e poi @[Edo](user:${EDO}).`;
    expect(parseMentions(md)).toEqual([
      { id: EDO, label: "Edoardo Salamone" },
      { id: NIC, label: "Nicola Ferrante" },
      { id: EDO, label: "Edo" },
    ]);
    expect(mentionedUserIds(md)).toEqual([EDO, NIC]);
  });

  it("ignores plain links, emails and malformed ids", () => {
    const md = `[doc](https://example.org) a@b.it @[Finto](user:123) @[Altro](https://x.y) @Edoardo`;
    expect(parseMentions(md)).toEqual([]);
    expect(mentionedUserIds(null)).toEqual([]);
  });

  it("does not span lines", () => {
    expect(parseMentions(`@[Edoardo\nSalamone](user:${EDO})`)).toEqual([]);
  });

  it("matches at the start only when asked to (tokenizer)", () => {
    expect(matchMentionAtStart(`@[Edoardo](user:${EDO}) ciao`)).toEqual({
      raw: `@[Edoardo](user:${EDO})`,
      label: "Edoardo",
      id: EDO,
    });
    expect(matchMentionAtStart(`ciao @[Edoardo](user:${EDO})`)).toBeNull();
  });
});

describe("newlyMentioned", () => {
  it("returns only who was not mentioned before the edit", () => {
    const before = `Vedi @[Edoardo](user:${EDO})`;
    const after = `Vedi @[Edoardo](user:${EDO}) e @[Nicola](user:${NIC})`;
    expect(newlyMentioned(before, after)).toEqual([NIC]);
    expect(newlyMentioned(null, after)).toEqual([EDO, NIC]);
    expect(newlyMentioned(after, before)).toEqual([]);
  });
});

describe("plain text projection", () => {
  it("keeps the name of a mention for full-text search", () => {
    expect(markdownToPlainText(`Chiedi a @[Edoardo Salamone](user:${EDO}) domani`)).toBe(
      "Chiedi a Edoardo Salamone domani",
    );
  });
});

describe("filterCandidates", () => {
  const people = [
    { display_name: "Claudio Gabbiani", email: "c.gabbiani@ntr.test" },
    { display_name: "Edoardo Salamone", email: "e.salamone@ntr.test" },
    { display_name: "Nicola Ferrante", email: "n.ferrante@ntr.test" },
    { display_name: "Niccolò Rossi", email: "rossi@ntr.test" },
  ];
  const names = (query: string, limit?: number) => filterCandidates(people, query, limit).map((p) => p.display_name);

  it("lists everybody for an empty query, up to the limit", () => {
    expect(names("")).toHaveLength(4);
    expect(names("", 2)).toEqual(["Claudio Gabbiani", "Edoardo Salamone"]);
  });

  it("matches the start of any word first, then anywhere, ignoring case and accents", () => {
    expect(names("sal")).toEqual(["Edoardo Salamone"]);
    expect(names("NIC")).toEqual(["Nicola Ferrante", "Niccolò Rossi"]);
    expect(names("niccolo")).toEqual(["Niccolò Rossi"]);
    expect(names("an")).toEqual(["Claudio Gabbiani", "Nicola Ferrante"]);
    expect(names("rossi@")).toEqual(["Niccolò Rossi"]);
    expect(names("zzz")).toEqual([]);
  });
});
