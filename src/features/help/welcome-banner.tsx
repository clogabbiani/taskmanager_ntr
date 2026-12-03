"use client";

import { useSyncExternalStore } from "react";
import Link from "next/link";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { it } from "@/i18n/it";
import { welcomeKey } from "./welcome";

const listeners = new Set<() => void>();
const subscribe = (notify: () => void) => {
  listeners.add(notify);
  return () => listeners.delete(notify);
};

function read(key: string): boolean {
  try {
    return window.localStorage.getItem(key) === null;
  } catch {
    // Storage blocked: do not show a banner that could never be dismissed.
    return false;
  }
}

/**
 * First-visit banner pointing at the quick guide (M4). Shown until dismissed,
 * remembered per user in this browser: no column was added for it.
 */
export function WelcomeBanner({ userId }: { userId: string }) {
  const key = welcomeKey(userId);
  // Hidden on the server and during hydration, then read from the browser.
  const visible = useSyncExternalStore(
    subscribe,
    () => read(key),
    () => false,
  );
  if (!visible) return null;

  const dismiss = () => {
    try {
      window.localStorage.setItem(key, new Date().toISOString());
    } catch {
      // Nothing to remember it with: it will show again.
    }
    listeners.forEach((notify) => notify());
  };

  return (
    <div
      role="status"
      className="bg-primary/5 border-primary/20 mb-4 flex items-center gap-3 rounded-lg border px-4 py-2.5 text-sm"
    >
      <p className="min-w-0 flex-1">
        <span className="font-medium">{it.help.welcome.title}</span>{" "}
        <Link href="/help" onClick={dismiss} className="text-primary underline underline-offset-4">
          {it.help.welcome.link}
        </Link>
      </p>
      <Button
        variant="ghost"
        size="icon"
        className="size-7 shrink-0"
        aria-label={it.help.welcome.dismiss}
        onClick={dismiss}
      >
        <X aria-hidden="true" />
      </Button>
    </div>
  );
}
