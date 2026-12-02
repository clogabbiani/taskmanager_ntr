import { requireMember } from "@/features/auth/session";
import { emailEnabled } from "@/features/email/enabled";
import { fetchPrefs } from "@/features/notifications/queries";
import { ProfileSettings } from "@/features/settings/components/profile-settings";
import { createClient } from "@/lib/supabase/server";

export default async function ProfileSettingsPage() {
  const member = await requireMember();
  const prefs = await fetchPrefs(await createClient(), member.id);
  return (
    <ProfileSettings
      user={{ display_name: member.displayName, email: member.email, avatar_url: member.avatarUrl }}
      prefs={prefs}
      emailEnabled={emailEnabled()}
    />
  );
}
