/**
 * From a notification to a message ready to send: subject, HTML (React Email)
 * and a plain-text alternative written by hand, so it reads well and is stable
 * in tests.
 */
import { render } from "@react-email/render";
import { createElement } from "react";
import {
  digestEmailContent,
  notificationEmailContent,
  type DigestContent,
  type EmailContent,
  type EmailNotification,
} from "./content";
import { DigestEmail, TEMPLATES } from "./templates";

export type RenderedEmail = { to: string; subject: string; html: string; text: string };

export function notificationText(content: EmailContent): string {
  return [
    content.headline,
    "",
    `${content.greeting} ${content.intro}`,
    ...(content.excerpt
      ? ["", content.excerpt.by, ...content.excerpt.text.split("\n").map((line) => `> ${line}`)]
      : []),
    "",
    `${content.action.label}: ${content.action.url}`,
    "",
    "--",
    content.footer.why,
    `${content.footer.prefsLabel}: ${content.footer.prefsUrl}`,
  ].join("\n");
}

export function digestText(content: DigestContent): string {
  return [
    `${content.greeting} ${content.intro}`,
    "",
    ...content.items.flatMap((item) => [
      `- ${item.headline}`,
      ...(item.title ? [`  ${item.title}`] : []),
      ...(item.url ? [`  ${item.url}`] : []),
    ]),
    ...(content.more ? ["", content.more] : []),
    "",
    `${content.action.label}: ${content.action.url}`,
    "",
    "--",
    content.footer.why,
    `${content.footer.prefsLabel}: ${content.footer.prefsUrl}`,
  ].join("\n");
}

export async function renderNotificationEmail(n: EmailNotification, appUrl: string): Promise<RenderedEmail> {
  const content = notificationEmailContent(n, appUrl);
  const html = await render(
    createElement(TEMPLATES[n.kind] as (props: { content: EmailContent }) => never, { content }),
  );
  return { to: n.recipient.email, subject: content.subject, html, text: notificationText(content) };
}

export async function renderDigestEmail(
  recipient: { email: string; name: string },
  notifications: readonly Pick<EmailNotification, "kind" | "actorName" | "issue">[],
  appUrl: string,
): Promise<RenderedEmail> {
  const content = digestEmailContent(recipient, notifications, appUrl);
  const html = await render(createElement(DigestEmail, { content }));
  return { to: recipient.email, subject: content.subject, html, text: digestText(content) };
}
