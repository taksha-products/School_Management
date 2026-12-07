/**
 * Calendar dates for attendance, as "YYYY-MM-DD" strings in the school's time zone.
 * Schools on the platform are in India, so "today" is taken in Asia/Kolkata: a teacher
 * marking at 00:30 IST is on the new day even though UTC is still on the old one.
 */
export const SCHOOL_TIME_ZONE = "Asia/Kolkata";

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH_PATTERN = /^(\d{4})-(\d{2})$/;

const dateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: SCHOOL_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit"
});

/** Today's date at the school, e.g. "2026-12-07". */
export const schoolToday = (now: Date = new Date()): string => dateFormatter.format(now);

/** True for a real calendar date written as YYYY-MM-DD (rejects 2026-02-30). */
export const isSchoolDate = (value: unknown): value is string => {
  if (typeof value !== "string") return false;
  const match = DATE_PATTERN.exec(value);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
};

/** Day of the week of a YYYY-MM-DD date, 0 = Sunday … 6 = Saturday. */
export const weekdayOf = (date: string): number => {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
};

/** Whole days from one YYYY-MM-DD date to another (negative when `to` is earlier). */
export const daysBetween = (from: string, to: string): number => {
  const toUtc = (value: string): number => {
    const [year, month, day] = value.split("-").map(Number);
    return Date.UTC(year, month - 1, day);
  };
  return Math.round((toUtc(to) - toUtc(from)) / 86_400_000);
};

/** The YYYY-MM-DD date a number of days after (or before, when negative) another. */
export const addDays = (date: string, days: number): string => {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
};

/** First and last date of a "YYYY-MM" month, or null when the month is not valid. */
export const monthRange = (month: unknown): { from: string; to: string } | null => {
  if (typeof month !== "string") return null;
  const match = MONTH_PATTERN.exec(month);
  if (!match) return null;
  const [year, monthNumber] = [Number(match[1]), Number(match[2])];
  if (monthNumber < 1 || monthNumber > 12) return null;
  const lastDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(lastDay).padStart(2, "0")}` };
};
