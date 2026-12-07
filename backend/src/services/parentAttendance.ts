import { Types } from "mongoose";

import { isAttended, sessionLabel, sessionsOn, type AttendanceStatus } from "../config/attendance";
import { AttendanceRecord } from "../models/AttendanceRecord";
import { loadSchoolContext } from "./classAccess";
import { schoolToday } from "../utils/schoolDate";

/**
 * A child's attendance for one month, for the parent app: each marked day with the status
 * of each session, and the month's totals.
 */
export type DayStatus = AttendanceStatus | null;

/**
 * One status for a child's day, for a quick glance: absent if absent in any session, then
 * late, then on leave, else present. Null when no session has been marked yet.
 */
export const dayStatus = (statuses: AttendanceStatus[]): DayStatus => {
  if (statuses.length === 0) return null;
  for (const status of ["absent", "late", "leave"] as const) {
    if (statuses.includes(status)) return status;
  }
  return "present";
};

/** Each child's attendance on one date: the status per session and the day's status. */
export const childrenAttendanceOn = async (input: {
  organizationId: string;
  studentIds: string[];
  date: string;
}): Promise<Map<string, { status: DayStatus; sessions: Record<string, AttendanceStatus> }>> => {
  const ids = input.studentIds.filter((id) => Types.ObjectId.isValid(id)).map((id) => new Types.ObjectId(id));
  const result = new Map<string, { status: DayStatus; sessions: Record<string, AttendanceStatus> }>();
  if (ids.length === 0) return result;
  const records = await AttendanceRecord.find({
    organizationId: new Types.ObjectId(input.organizationId),
    date: input.date,
    "entries.studentId": { $in: ids }
  })
    .select("session entries")
    .lean();
  const wanted = new Set(ids.map(String));
  for (const record of records) {
    for (const entry of record.entries) {
      const id = String(entry.studentId);
      if (!wanted.has(id)) continue;
      const row = result.get(id) ?? { status: null, sessions: {} };
      row.sessions[record.session] = entry.status;
      result.set(id, row);
    }
  }
  for (const row of result.values()) row.status = dayStatus(Object.values(row.sessions));
  return result;
};

export const childAttendanceMonth = async (input: {
  organizationId: string;
  studentId: string;
  from: string;
  to: string;
}) => {
  const ctx = await loadSchoolContext(input.organizationId);
  if (!ctx) return null;
  const studentId = new Types.ObjectId(input.studentId);

  const records = await AttendanceRecord.find(
    {
      organizationId: ctx.orgId,
      "entries.studentId": studentId,
      date: { $gte: input.from, $lte: input.to }
    },
    { date: 1, session: 1, entries: { $elemMatch: { studentId } } }
  )
    .sort({ date: 1, session: 1 })
    .lean();

  const days = new Map<string, Record<string, AttendanceStatus>>();
  const totals = { marked: 0, present: 0, absent: 0, late: 0, leave: 0 };
  for (const record of records) {
    const status = record.entries[0]?.status;
    if (!status) continue;
    const day = days.get(record.date) ?? {};
    day[record.session] = status;
    days.set(record.date, day);
    totals.marked += 1;
    totals[status] += 1;
  }
  const attended = records.reduce(
    (sum, r) => sum + (r.entries[0] && isAttended(r.entries[0].status) ? 1 : 0),
    0
  );

  return {
    sessions: sessionsOn(ctx.attendance, schoolToday()),
    /** Names for every session key, also ones from before the school changed modes. */
    sessionLabels: {
      day: sessionLabel(ctx.attendance, "day"),
      am: sessionLabel(ctx.attendance, "am"),
      pm: sessionLabel(ctx.attendance, "pm")
    },
    weeklyOffDays: ctx.attendance.weeklyOffDays,
    days: [...days.entries()].map(([date, sessions]) => ({ date, sessions })),
    summary: {
      ...totals,
      percentage: totals.marked > 0 ? Math.round((attended / totals.marked) * 1000) / 10 : null
    }
  };
};
