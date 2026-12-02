/**
 * Email templates (CLAUDE.md §5.4), rendered with React Email's `render`. One
 * template per notification kind plus the daily digest; they share one layout
 * and differ in accent colour and in the text content.ts prepares. Inline
 * styles and tables only: mail clients ignore almost everything else.
 */
import type { CSSProperties, ReactNode } from "react";
import type { NotificationKind } from "@/features/notifications/model";
import { it } from "@/i18n/it";
import type { DigestContent, EmailContent } from "./content";

const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

const styles = {
  body: { margin: 0, padding: "24px 0", backgroundColor: "#f4f4f5", fontFamily: FONT, color: "#18181b" },
  card: { width: "100%", maxWidth: 560, margin: "0 auto", backgroundColor: "#ffffff", borderRadius: 8 },
  brand: { padding: "16px 24px", fontSize: 13, fontWeight: 700, letterSpacing: "0.04em", color: "#ffffff" },
  content: { padding: "24px" },
  text: { margin: "0 0 12px", fontSize: 15, lineHeight: "22px" },
  headline: { margin: "0 0 12px", fontSize: 18, lineHeight: "26px", fontWeight: 600 },
  muted: { margin: "0 0 4px", fontSize: 13, lineHeight: "18px", color: "#71717a" },
  quote: {
    margin: "0 0 20px",
    padding: "10px 14px",
    borderLeft: "3px solid #d4d4d8",
    backgroundColor: "#fafafa",
    fontSize: 14,
    lineHeight: "21px",
    whiteSpace: "pre-wrap",
  },
  button: {
    display: "inline-block",
    padding: "10px 18px",
    borderRadius: 6,
    backgroundColor: "#18181b",
    color: "#ffffff",
    fontSize: 14,
    fontWeight: 600,
    textDecoration: "none",
  },
  footer: { padding: "16px 24px 24px", fontSize: 12, lineHeight: "18px", color: "#71717a" },
  link: { color: "#2563eb" },
  item: { padding: "10px 0", borderBottom: "1px solid #e4e4e7", fontSize: 14, lineHeight: "20px" },
} satisfies Record<string, CSSProperties>;

/** Accent of the header band, one per kind. */
export const ACCENTS: Record<NotificationKind | "digest", string> = {
  mention: "#2563eb",
  assigned: "#7c3aed",
  comment: "#0f766e",
  status_changed: "#b45309",
  due_soon: "#b91c1c",
  digest: "#18181b",
};

function Layout({
  accent,
  preview,
  children,
  footer,
}: {
  accent: string;
  /** Text mail clients show next to the subject. */
  preview: string;
  children: ReactNode;
  footer: EmailContent["footer"];
}) {
  return (
    <html lang="it">
      {/* eslint-disable-next-line @next/next/no-head-element -- an email document, not a page of the app */}
      <head>
        <meta httpEquiv="Content-Type" content="text/html; charset=UTF-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
      </head>
      <body style={styles.body}>
        <div style={{ display: "none", overflow: "hidden", maxHeight: 0, opacity: 0 }}>{preview}</div>
        <table role="presentation" cellPadding={0} cellSpacing={0} style={styles.card}>
          <tbody>
            <tr>
              <td style={{ ...styles.brand, backgroundColor: accent, borderRadius: "8px 8px 0 0" }}>{it.app.name}</td>
            </tr>
            <tr>
              <td style={styles.content}>{children}</td>
            </tr>
            <tr>
              <td style={styles.footer}>
                {footer.why}{" "}
                <a href={footer.prefsUrl} style={styles.link}>
                  {footer.prefsLabel}
                </a>
                .
              </td>
            </tr>
          </tbody>
        </table>
      </body>
    </html>
  );
}

function NotificationTemplate({ content, accent }: { content: EmailContent; accent: string }) {
  return (
    <Layout accent={accent} preview={content.headline} footer={content.footer}>
      <p style={styles.headline}>{content.headline}</p>
      <p style={styles.text}>
        {content.greeting} {content.intro}
      </p>
      {content.excerpt ? (
        <>
          <p style={styles.muted}>{content.excerpt.by}</p>
          <p style={styles.quote}>{content.excerpt.text}</p>
        </>
      ) : null}
      <p style={{ margin: "8px 0 0" }}>
        <a href={content.action.url} style={styles.button}>
          {content.action.label}
        </a>
      </p>
    </Layout>
  );
}

type Props = { content: EmailContent };

export const MentionEmail = ({ content }: Props) => <NotificationTemplate content={content} accent={ACCENTS.mention} />;
export const AssignedEmail = ({ content }: Props) => (
  <NotificationTemplate content={content} accent={ACCENTS.assigned} />
);
export const CommentEmail = ({ content }: Props) => <NotificationTemplate content={content} accent={ACCENTS.comment} />;
export const StatusChangedEmail = ({ content }: Props) => (
  <NotificationTemplate content={content} accent={ACCENTS.status_changed} />
);
export const DueSoonEmail = ({ content }: Props) => (
  <NotificationTemplate content={content} accent={ACCENTS.due_soon} />
);

/** Template of each notification kind. */
export const TEMPLATES: Record<NotificationKind, (props: Props) => ReactNode> = {
  mention: MentionEmail,
  assigned: AssignedEmail,
  comment: CommentEmail,
  status_changed: StatusChangedEmail,
  due_soon: DueSoonEmail,
};

export function DigestEmail({ content }: { content: DigestContent }) {
  return (
    <Layout accent={ACCENTS.digest} preview={content.intro} footer={content.footer}>
      <p style={styles.text}>
        {content.greeting} {content.intro}
      </p>
      <table role="presentation" cellPadding={0} cellSpacing={0} style={{ width: "100%", margin: "0 0 20px" }}>
        <tbody>
          {content.items.map((item, index) => (
            <tr key={index}>
              <td style={styles.item}>
                {item.url ? (
                  <a href={item.url} style={{ ...styles.link, fontWeight: 600, textDecoration: "none" }}>
                    {item.headline}
                  </a>
                ) : (
                  <strong>{item.headline}</strong>
                )}
                {item.title ? <div style={{ color: "#71717a", fontSize: 13 }}>{item.title}</div> : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {content.more ? <p style={styles.muted}>{content.more}</p> : null}
      <p style={{ margin: "12px 0 0" }}>
        <a href={content.action.url} style={styles.button}>
          {content.action.label}
        </a>
      </p>
    </Layout>
  );
}
