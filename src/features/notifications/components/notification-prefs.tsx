"use client";

/**
 * Email preferences (CLAUDE.md §5.5): the three switches of notification_prefs
 * and the daily digest. Each change is saved at once.
 */
import { useState } from "react";
import { toast } from "sonner";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { it } from "@/i18n/it";
import { updateNotificationPrefs } from "../actions";
import { EMAIL_DIGESTS, type EmailDigest, type NotificationPrefs } from "../model";

const SWITCHES = [
  ["email_on_mention", it.settings.profile.emailOnMention, it.settings.profile.emailOnMentionHint],
  ["email_on_assign", it.settings.profile.emailOnAssign, it.settings.profile.emailOnAssignHint],
  ["email_on_comment", it.settings.profile.emailOnComment, it.settings.profile.emailOnCommentHint],
] as const;

export function NotificationPrefsForm({ initial }: { initial: NotificationPrefs }) {
  const [prefs, setPrefs] = useState(initial);
  const [saving, setSaving] = useState(false);

  const save = async (next: NotificationPrefs) => {
    const previous = prefs;
    setPrefs(next);
    setSaving(true);
    const result = await updateNotificationPrefs(next);
    setSaving(false);
    if (result.ok) {
      toast.success(it.settings.profile.prefsSaved);
    } else {
      setPrefs(previous);
      toast.error(it.errors[result.error]);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {SWITCHES.map(([key, label, hint]) => (
        <div key={key} className="flex items-start justify-between gap-4">
          <div className="flex flex-col gap-0.5">
            <Label htmlFor={`pref-${key}`}>{label}</Label>
            <p id={`pref-${key}-hint`} className="text-muted-foreground text-sm">
              {hint}
            </p>
          </div>
          <Switch
            id={`pref-${key}`}
            aria-describedby={`pref-${key}-hint`}
            checked={prefs[key]}
            disabled={saving}
            onCheckedChange={(checked) => void save({ ...prefs, [key]: checked })}
          />
        </div>
      ))}
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="pref-digest">{it.settings.profile.digest}</Label>
        <Select
          value={prefs.email_digest}
          disabled={saving}
          onValueChange={(value) => void save({ ...prefs, email_digest: value as EmailDigest })}
        >
          <SelectTrigger id="pref-digest" className="w-full sm:w-72" aria-describedby="pref-digest-hint">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {EMAIL_DIGESTS.map((value) => (
              <SelectItem key={value} value={value}>
                {it.settings.profile.digestOptions[value]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p id="pref-digest-hint" className="text-muted-foreground text-sm">
          {it.settings.profile.digestHint}
        </p>
      </div>
    </div>
  );
}
