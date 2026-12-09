import type { OrgAttendanceSettings } from "../models/Organization";
import { addDays } from "../utils/schoolDate";

/**
 * Attendance rules shared by the routes. A school takes attendance once a day (session
 * "day") or twice (sessions "am" and "pm"); the admin chooses in Settings → Attendance.
 */
export const ATTENDANCE_STATUSES = ["present", "absent", "late", "leave"] as const;
export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number];

export const ATTENDANCE_SESSIONS = ["day", "am", "pm"] as const;
export type AttendanceSession = (typeof ATTENDANCE_SESSIONS)[number];

export interface AttendanceSessionInfo {
  key: AttendanceSession;
  label: string;
}

export interface AttendanceSettings {
  /** The mode the admin chose. It may start only on `sessionsPerDayFrom` (see sessionsOn). */
  sessionsPerDay: 1 | 2;
  /** Set while a change of mode is waiting for its first day; days before it use the old mode. */
  sessionsPerDayFrom: string | null;
  previousSessionsPerDay: 1 | 2 | null;
  morningLabel: string;
  afternoonLabel: string;
  weeklyOffDays: number[];
  /** The sessions of the chosen mode, in order. For a given day use sessionsOn. */
  sessions: AttendanceSessionInfo[];
}

const toMode = (value: unknown): 1 | 2 => (value === 2 ? 2 : 1);

export const DEFAULT_MORNING_LABEL = "Morning";
export const DEFAULT_AFTERNOON_LABEL = "Afternoon";
const DEFAULT_OFF_DAYS = [0];
const MAX_LABEL = 30;

/** A school's attendance settings with defaults filled in (once a day, Sunday off). */
export const resolveAttendanceSettings = (
  stored: OrgAttendanceSettings | null | undefined
): AttendanceSettings => {
  const sessionsPerDay = toMode(stored?.sessionsPerDay);
  const pending =
    typeof stored?.sessionsPerDayFrom === "string" &&
    (stored.previousSessionsPerDay === 1 || stored.previousSessionsPerDay === 2);
  const morningLabel = stored?.morningLabel?.trim() || DEFAULT_MORNING_LABEL;
  const afternoonLabel = stored?.afternoonLabel?.trim() || DEFAULT_AFTERNOON_LABEL;
  const weeklyOffDays = Array.isArray(stored?.weeklyOffDays)
    ? [...new Set(stored.weeklyOffDays.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort((a, b) => a - b)
    : DEFAULT_OFF_DAYS;
  return {
    sessionsPerDay,
    sessionsPerDayFrom: pending ? stored!.sessionsPerDayFrom! : null,
    previousSessionsPerDay: pending ? toMode(stored!.previousSessionsPerDay) : null,
    morningLabel,
    afternoonLabel,
    weeklyOffDays,
    sessions: sessionsForMode(sessionsPerDay, morningLabel, afternoonLabel)
  };
};

const sessionsForMode = (mode: 1 | 2, morningLabel: string, afternoonLabel: string): AttendanceSessionInfo[] =>
  mode === 2
    ? [
        { key: "am", label: morningLabel },
        { key: "pm", label: afternoonLabel }
      ]
    : [{ key: "day", label: "Attendance" }];

/** Once or twice a day, as it applies on a date (a change of mode starts on its own date). */
export const sessionsPerDayOn = (settings: AttendanceSettings, date: string): 1 | 2 =>
  settings.sessionsPerDayFrom && settings.previousSessionsPerDay && date < settings.sessionsPerDayFrom
    ? settings.previousSessionsPerDay
    : settings.sessionsPerDay;

/** The sessions teachers mark on a date, in order. */
export const sessionsOn = (settings: AttendanceSettings, date: string): AttendanceSessionInfo[] =>
  sessionsForMode(sessionsPerDayOn(settings, date), settings.morningLabel, settings.afternoonLabel);

/**
 * The mode fields to store when the admin saves a mode. A change never alters today, where
 * sheets may already be marked: it starts tomorrow. Choosing today's mode again cancels a
 * change that has not started yet.
 */
export const scheduleSessionsPerDay = (
  current: AttendanceSettings,
  chosen: 1 | 2,
  today: string
): Pick<OrgAttendanceSettings, "sessionsPerDay" | "sessionsPerDayFrom" | "previousSessionsPerDay"> => {
  const todays = sessionsPerDayOn(current, today);
  if (chosen === todays) return { sessionsPerDay: chosen, sessionsPerDayFrom: undefined, previousSessionsPerDay: undefined };
  return { sessionsPerDay: chosen, sessionsPerDayFrom: addDays(today, 1), previousSessionsPerDay: todays };
};

/** Label for a stored session key, also for keys from before the school changed modes. */
export const sessionLabel = (settings: AttendanceSettings, session: string): string =>
  session === "am"
    ? settings.morningLabel
    : session === "pm"
      ? settings.afternoonLabel
      : "Attendance";

/**
 * Checks a settings update from the admin. Returns the values to store, or a message
 * saying what is wrong.
 */
export const parseAttendanceSettings = (
  body: Record<string, unknown>
):
  | { ok: true; value: { sessionsPerDay: 1 | 2; morningLabel: string; afternoonLabel: string; weeklyOffDays: number[] } }
  | { ok: false; message: string } => {
  const sessionsPerDay = body.sessionsPerDay;
  if (sessionsPerDay !== 1 && sessionsPerDay !== 2) {
    return { ok: false, message: "Choose once or twice a day" };
  }
  const label = (value: unknown, fallback: string): string | null => {
    if (value === undefined || value === null || value === "") return fallback;
    if (typeof value !== "string") return null;
    const text = value.trim();
    if (!text) return fallback;
    return text.length > MAX_LABEL ? null : text;
  };
  const morningLabel = label(body.morningLabel, DEFAULT_MORNING_LABEL);
  const afternoonLabel = label(body.afternoonLabel, DEFAULT_AFTERNOON_LABEL);
  if (morningLabel === null || afternoonLabel === null) {
    return { ok: false, message: `Session names can be up to ${MAX_LABEL} characters` };
  }
  if (sessionsPerDay === 2 && morningLabel.toLowerCase() === afternoonLabel.toLowerCase()) {
    return { ok: false, message: "The two sessions need different names" };
  }
  const offDays = body.weeklyOffDays;
  if (
    !Array.isArray(offDays) ||
    !offDays.every((d) => Number.isInteger(d) && (d as number) >= 0 && (d as number) <= 6)
  ) {
    return { ok: false, message: "Weekly off days must be days of the week (0 = Sunday)" };
  }
  const uniqueOff = [...new Set(offDays as number[])].sort((a, b) => a - b);
  if (uniqueOff.length === 7) {
    return { ok: false, message: "At least one day of the week must be a school day" };
  }
  return {
    ok: true,
    value: { sessionsPerDay, morningLabel, afternoonLabel, weeklyOffDays: uniqueOff }
  };
};

/** Present and late count as attended; absent and on leave do not. */
export const isAttended = (status: AttendanceStatus): boolean =>
  status === "present" || status === "late";
