import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api } from "@/lib/api";

export type ParentNotificationType =
  | "general"
  | "announcement"
  | "fee"
  | "bus"
  | "marks"
  | "attendance"
  | "other";

export interface ParentNotification {
  id: string;
  title: string;
  body: string;
  type: ParentNotificationType;
  publishedAt: string;
  read: boolean;
  /** The child this is about, when it targets one of the parent's children. */
  studentId: string | null;
}

export interface ParentInbox {
  items: ParentNotification[];
  unreadCount: number;
}

export const PARENT_INBOX_KEY = ["parent-notifications"] as const;

/** The parent's notifications. Checked again every minute and when the app comes back into view. */
export const useParentInbox = () =>
  useQuery({
    queryKey: PARENT_INBOX_KEY,
    queryFn: async () => (await api.get<{ data: ParentInbox }>("/api/parent/notifications")).data.data,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true
  });

/** Marks one notification read (`id`) or all of them (`"all"`), updating the list straight away. */
export const useMarkRead = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string | "all") => {
      if (id === "all") await api.post("/api/parent/notifications/read-all");
      else await api.post(`/api/parent/notifications/${id}/read`);
    },
    onMutate: async (id) => {
      await queryClient.cancelQueries({ queryKey: PARENT_INBOX_KEY });
      const previous = queryClient.getQueryData<ParentInbox>(PARENT_INBOX_KEY);
      if (previous) {
        const items = previous.items.map((n) => (id === "all" || n.id === id ? { ...n, read: true } : n));
        queryClient.setQueryData<ParentInbox>(PARENT_INBOX_KEY, {
          items,
          unreadCount: items.filter((n) => !n.read).length
        });
      }
      return { previous };
    },
    onError: (_error, _id, context) => {
      if (context?.previous) queryClient.setQueryData(PARENT_INBOX_KEY, context.previous);
    },
    onSettled: () => void queryClient.invalidateQueries({ queryKey: PARENT_INBOX_KEY })
  });
};

/** "Just now", "5 min ago", "3:40 pm", or a date for older ones. */
export const formatNotificationTime = (iso: string, now: Date = new Date()): string => {
  const date = new Date(iso);
  const minutes = Math.floor((now.getTime() - date.getTime()) / 60_000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min ago`;
  const sameDay = date.toDateString() === now.toDateString();
  if (sameDay) return date.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
  return date.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
};

/** Section heading for a notification's day: Today, Yesterday, or the date. */
export const notificationDayLabel = (iso: string, now: Date = new Date()): string => {
  const date = new Date(iso);
  const startOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((startOf(now) - startOf(date)) / 86_400_000);
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  return date.toLocaleDateString("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
    ...(date.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {})
  });
};
