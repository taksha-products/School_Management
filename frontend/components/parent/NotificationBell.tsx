"use client";

import { Bell } from "lucide-react";
import Link from "next/link";
import type { CSSProperties, JSX } from "react";

import { useParentInbox } from "@/lib/parentNotifications";
import { cn } from "@/lib/utils";

/** Bell that opens the parent's notifications, with the number of unread ones. */
export const NotificationBell = ({
  className,
  style
}: {
  className?: string;
  style?: CSSProperties;
}): JSX.Element => {
  const { data } = useParentInbox();
  const unread = data?.unreadCount ?? 0;
  const label = unread > 0 ? `Notifications, ${unread} unread` : "Notifications";

  return (
    <Link
      href="/parent/notifications"
      aria-label={label}
      title={label}
      className={cn("relative inline-flex h-9 w-9 items-center justify-center rounded-full", className)}
      style={style}
    >
      <Bell className="h-[22px] w-[22px]" />
      {unread > 0 && (
        <span className="absolute -right-0.5 -top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-rose-600 px-1 text-[11px] font-bold leading-none text-white ring-2 ring-white">
          {unread > 9 ? "9+" : unread}
        </span>
      )}
    </Link>
  );
};
