"use client";

import {
  ArrowLeft,
  Bell,
  Bus,
  CalendarX2,
  CheckCheck,
  ChevronRight,
  GraduationCap,
  Megaphone,
  Wallet,
  type LucideIcon
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { JSX } from "react";

import {
  formatNotificationTime,
  notificationDayLabel,
  useMarkRead,
  useParentInbox,
  type ParentNotification,
  type ParentNotificationType
} from "@/lib/parentNotifications";
import { cn } from "@/lib/utils";

/** Icon and colours per kind of notification, in the parent app's pastel palette. */
const KIND: Record<ParentNotificationType, { icon: LucideIcon; bg: string; fg: string; label: string }> = {
  attendance: { icon: CalendarX2, bg: "#FDE7EB", fg: "#BE123C", label: "Attendance" },
  fee: { icon: Wallet, bg: "#F0E3D9", fg: "#A8562F", label: "Fees" },
  bus: { icon: Bus, bg: "#DCE8EE", fg: "#2F5F7A", label: "Bus" },
  marks: { icon: GraduationCap, bg: "#E0DBF1", fg: "#4E3F99", label: "Marks" },
  announcement: { icon: Megaphone, bg: "#DBEDDF", fg: "#2E7349", label: "Announcement" },
  general: { icon: Megaphone, bg: "#DBEDDF", fg: "#2E7349", label: "From school" },
  other: { icon: Bell, bg: "#F4F5F6", fg: "#52525B", label: "From school" }
};

/** Where tapping a notification goes, if anywhere. */
const destination = (n: ParentNotification): string | null =>
  n.type === "attendance" && n.studentId ? `/parent/child/${n.studentId}?tab=attendance` : null;

const NotificationRow = ({
  item,
  onOpen
}: {
  item: ParentNotification;
  onOpen: (item: ParentNotification) => void;
}): JSX.Element => {
  const kind = KIND[item.type] ?? KIND.other;
  const Icon = kind.icon;
  const goesSomewhere = destination(item) !== null;

  return (
    <li>
      <button
        type="button"
        onClick={() => onOpen(item)}
        className={cn(
          "flex w-full gap-3 rounded-[20px] p-4 text-left transition md:border",
          item.read
            ? "bg-white hover:bg-[#FAFAFA] md:border-gray-200"
            : "bg-[#F4F5F6] hover:bg-[#EEEFF1] md:border-transparent"
        )}
      >
        <span
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl"
          style={{ backgroundColor: kind.bg, color: kind.fg }}
          aria-hidden
        >
          <Icon className="h-5 w-5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-start justify-between gap-2">
            <span
              className={cn(
                "text-[15px] leading-5 text-[#141414]",
                item.read ? "font-medium" : "font-bold"
              )}
            >
              {item.title}
            </span>
            <span className="flex shrink-0 items-center gap-1.5 pt-0.5 text-xs text-[#8A8F98]">
              {formatNotificationTime(item.publishedAt)}
              {!item.read && <span className="h-2 w-2 rounded-full bg-rose-600" aria-label="Unread" />}
            </span>
          </span>
          <span className="mt-1 block text-sm leading-5 text-[#52525B]">{item.body}</span>
          <span className="mt-2 flex items-center gap-1 text-xs font-semibold" style={{ color: kind.fg }}>
            {kind.label}
            {goesSomewhere && (
              <>
                <span className="text-[#C4C4C8]">·</span> See attendance
                <ChevronRight className="h-3.5 w-3.5" />
              </>
            )}
          </span>
        </span>
      </button>
    </li>
  );
};

/** The parent's notifications: absence alerts and school notices, newest first. */
const ParentNotificationsPage = (): JSX.Element => {
  const router = useRouter();
  const inbox = useParentInbox();
  const markRead = useMarkRead();
  const items = inbox.data?.items ?? [];
  const unread = inbox.data?.unreadCount ?? 0;

  const open = (item: ParentNotification): void => {
    if (!item.read) markRead.mutate(item.id);
    const href = destination(item);
    if (href) router.push(href);
  };

  // Group by day, keeping the newest-first order.
  const groups: { label: string; items: ParentNotification[] }[] = [];
  for (const item of items) {
    const label = notificationDayLabel(item.publishedAt);
    const last = groups[groups.length - 1];
    if (last && last.label === label) last.items.push(item);
    else groups.push({ label, items: [item] });
  }

  return (
    <div className="mx-auto max-w-2xl">
      <div className="pb-5 pt-3 md:pt-0">
        <Link
          href="/parent/dashboard"
          aria-label="Go back"
          className="mb-4 inline-flex h-11 w-11 items-center justify-center rounded-full bg-[#F4F5F6] text-[#141414] transition hover:bg-[#EBECEE] md:hidden"
        >
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <div className="flex items-end justify-between gap-3">
          <div>
            <h1 className="text-[30px] font-extrabold leading-tight tracking-tight text-[#141414]">Notifications</h1>
            <p className="mt-1 text-sm text-[#6B7280]">
              {inbox.isLoading
                ? "Loading…"
                : unread > 0
                  ? `${unread} unread`
                  : items.length > 0
                    ? "You're all caught up"
                    : "Absence alerts and school notices"}
            </p>
          </div>
          {unread > 0 && (
            <button
              type="button"
              onClick={() => markRead.mutate("all")}
              disabled={markRead.isPending}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[#F4F5F6] px-3.5 py-2 text-sm font-semibold text-[#141414] transition hover:bg-[#EBECEE] disabled:opacity-60"
            >
              <CheckCheck className="h-4 w-4" />
              Mark all read
            </button>
          )}
        </div>
      </div>

      {inbox.isLoading ? (
        <ul className="space-y-2" aria-hidden>
          {[0, 1, 2].map((i) => (
            <li key={i} className="flex animate-pulse gap-3 rounded-[20px] bg-[#F4F5F6] p-4">
              <span className="h-11 w-11 rounded-2xl bg-[#E4E5E7]" />
              <span className="flex-1 space-y-2 pt-1">
                <span className="block h-3.5 w-2/3 rounded bg-[#E4E5E7]" />
                <span className="block h-3 w-full rounded bg-[#E4E5E7]" />
              </span>
            </li>
          ))}
        </ul>
      ) : inbox.isError ? (
        <div className="rounded-[20px] bg-rose-50 p-5 text-sm text-rose-800">
          Couldn&apos;t load your notifications.{" "}
          <button type="button" className="font-semibold underline" onClick={() => void inbox.refetch()}>
            Try again
          </button>
        </div>
      ) : items.length === 0 ? (
        <div className="flex flex-col items-center rounded-[20px] bg-[#F4F5F6] px-6 py-12 text-center">
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-white text-[#8A8F98]">
            <Bell className="h-6 w-6" />
          </span>
          <p className="mt-4 text-[17px] font-bold text-[#141414]">No notifications yet</p>
          <p className="mt-1 max-w-xs text-sm text-[#6B7280]">
            If your child is marked absent, or the school sends a notice, it will show up here.
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {groups.map((group) => (
            <section key={group.label}>
              <h2 className="mb-2 px-1 text-xs font-bold uppercase tracking-wide text-[#8A8F98]">{group.label}</h2>
              <ul className="space-y-2">
                {group.items.map((item) => (
                  <NotificationRow key={item.id} item={item} onOpen={open} />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
};

export default ParentNotificationsPage;
