import type { AttendanceStatus } from "@/types/attendance";

/** Display details for each attendance status, in the order the buttons show them. */
export const STATUS_OPTIONS: Array<{
  value: AttendanceStatus;
  label: string;
  short: string;
  /** Classes for the selected button. */
  active: string;
  /** Classes for a small badge. */
  badge: string;
}> = [
  { value: "present", label: "Present", short: "P", active: "bg-emerald-600 text-white", badge: "bg-emerald-50 text-emerald-700" },
  { value: "absent", label: "Absent", short: "A", active: "bg-rose-600 text-white", badge: "bg-rose-50 text-rose-700" },
  { value: "late", label: "Late", short: "L", active: "bg-amber-500 text-white", badge: "bg-amber-50 text-amber-800" },
  { value: "leave", label: "On leave", short: "OL", active: "bg-sky-600 text-white", badge: "bg-sky-50 text-sky-700" }
];

export const statusOption = (status: AttendanceStatus) =>
  STATUS_OPTIONS.find((option) => option.value === status)!;

export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** "2026-12-07" -> "Mon, 7 Dec 2026" (the date is a calendar date, not a moment). */
export const formatSchoolDate = (date: string, withWeekday = true): string => {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString("en-IN", {
    ...(withWeekday ? { weekday: "short" } : {}),
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC"
  });
};

/** "2026-12" -> "December 2026" */
export const formatMonth = (month: string): string => {
  const [year, monthNumber] = month.split("-").map(Number);
  return new Date(Date.UTC(year, monthNumber - 1, 1)).toLocaleDateString("en-IN", {
    month: "long",
    year: "numeric",
    timeZone: "UTC"
  });
};

export const addDays = (date: string, days: number): string => {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
};

export const addMonths = (month: string, months: number): string => {
  const [year, monthNumber] = month.split("-").map(Number);
  return new Date(Date.UTC(year, monthNumber - 1 + months, 1)).toISOString().slice(0, 7);
};

export const formatTime = (iso: string): string =>
  new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });

export const classQuery = (params: Record<string, string>): string =>
  new URLSearchParams(params).toString();
