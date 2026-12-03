import type { Metadata } from "next";
import { requireMember } from "@/features/auth/session";
import { it } from "@/i18n/it";

export const metadata: Metadata = { title: it.help.title };

const h = it.help;

function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={`help-${id}`} className="scroll-mt-20" id={id}>
      <h2 id={`help-${id}`} className="text-lg font-semibold tracking-tight">
        {title}
      </h2>
      <div className="text-foreground/90 mt-2 flex flex-col gap-2 text-sm leading-relaxed">{children}</div>
    </section>
  );
}

const cell = "border-b px-3 py-2 text-left align-top";

/** Quick guide (CLAUDE.md §9 M4): one page, text only, all content in src/i18n/it.ts. */
export default async function HelpPage() {
  await requireMember();
  const toc = [...h.sections, h.shortcuts, h.roles, h.jira];

  return (
    <article className="mx-auto flex max-w-3xl flex-col gap-8 pb-16">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">{h.title}</h1>
        <p className="text-muted-foreground mt-2 text-sm leading-relaxed">{h.intro}</p>
      </header>

      <nav aria-label={h.toc} className="bg-muted/40 rounded-lg border p-4">
        <p className="text-sm font-medium">{h.toc}</p>
        <ul className="mt-2 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
          {toc.map((s) => (
            <li key={s.id}>
              <a href={`#${s.id}`} className="text-primary underline-offset-4 hover:underline">
                {s.title}
              </a>
            </li>
          ))}
        </ul>
      </nav>

      {h.sections.map((s) => (
        <Section key={s.id} id={s.id} title={s.title}>
          {s.paragraphs.map((p) => (
            <p key={p}>{p}</p>
          ))}
          {s.items.length > 0 ? (
            <ul className="flex list-disc flex-col gap-1 pl-5">
              {s.items.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          ) : null}
          {"note" in s ? <p className="text-muted-foreground">{s.note}</p> : null}
        </Section>
      ))}

      <Section id={h.shortcuts.id} title={h.shortcuts.title}>
        <p>{h.shortcuts.intro}</p>
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full border-collapse text-sm">
            <thead className="bg-muted/50">
              <tr>
                <th scope="col" className={cell}>
                  {h.shortcuts.columns.where}
                </th>
                <th scope="col" className={cell}>
                  {h.shortcuts.columns.keys}
                </th>
                <th scope="col" className={cell}>
                  {h.shortcuts.columns.action}
                </th>
              </tr>
            </thead>
            <tbody>
              {h.shortcuts.rows.map((row) => (
                <tr key={`${row.where}-${row.keys}`}>
                  <td className={cell}>{row.where}</td>
                  <td className={`${cell} whitespace-nowrap`}>
                    <kbd className="bg-muted rounded border px-1.5 py-0.5 font-mono text-xs">{row.keys}</kbd>
                  </td>
                  <td className={cell}>{row.action}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section id={h.roles.id} title={h.roles.title}>
        <p>{h.roles.intro}</p>
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full border-collapse text-sm">
            <thead className="bg-muted/50">
              <tr>
                {(["action", "viewer", "member", "admin"] as const).map((column) => (
                  <th key={column} scope="col" className={cell}>
                    {h.roles.columns[column]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {h.roles.rows.map((row) => (
                <tr key={row.action}>
                  <th scope="row" className={`${cell} font-normal`}>
                    {row.action}
                  </th>
                  {(["viewer", "member", "admin"] as const).map((role) => (
                    <td key={role} className={cell}>
                      {h.roles[row[role]]}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-muted-foreground">{h.roles.note}</p>
      </Section>

      <Section id={h.jira.id} title={h.jira.title}>
        {h.jira.paragraphs.map((p) => (
          <p key={p}>{p}</p>
        ))}
      </Section>
    </article>
  );
}
