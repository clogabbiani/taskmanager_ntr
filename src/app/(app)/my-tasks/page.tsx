import { redirect } from "next/navigation";

/** Old address of "I miei task", kept for bookmarks. */
export default function LegacyMyTasksPage() {
  redirect("/me");
}
