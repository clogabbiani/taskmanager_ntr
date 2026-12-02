import type { Metadata } from "next";
import { requireMember } from "@/features/auth/session";
import { NotificationsPage } from "@/features/notifications/components/notifications-page";
import { it } from "@/i18n/it";

export const metadata: Metadata = { title: it.notifications.title };

export default async function Page() {
  await requireMember();
  return <NotificationsPage />;
}
