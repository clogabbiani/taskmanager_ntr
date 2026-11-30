import type { Metadata } from "next";
import { MyTasks } from "@/features/my-tasks/components/my-tasks";
import { it } from "@/i18n/it";

export const metadata: Metadata = { title: it.myTasks.title };

export default function MyTasksPage() {
  return <MyTasks />;
}
