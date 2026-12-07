import { Types, type AnyBulkWriteOperation } from "mongoose";

import type { AttendanceSession, AttendanceStatus } from "../config/attendance";
import { Notification, type INotification } from "../models/Notification";
import { NotificationRead } from "../models/NotificationRead";

/**
 * Absence alerts for parents. Each absent mark has one notification, found by its
 * sourceKey, so saving the same attendance again never sends a second alert. Correcting a
 * mark away from absent withdraws the alert; marking absent again brings it back.
 */
export const absenceAlertKey = (date: string, session: AttendanceSession, studentId: string): string =>
  `attendance:${date}:${session}:${studentId}`;

const formatDate = (date: string): string => {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC"
  });
};

export interface AlertStudent {
  studentId: string;
  name: string;
  status: AttendanceStatus;
}

export const syncAbsenceAlerts = async (input: {
  orgId: Types.ObjectId;
  date: string;
  session: AttendanceSession;
  /** Label shown to the parent for this session, e.g. "Morning"; null for once a day. */
  sessionName: string | null;
  students: AlertStudent[];
  markedBy: Types.ObjectId;
}): Promise<void> => {
  const now = new Date();
  const when = input.sessionName
    ? `for the ${input.sessionName.toLowerCase()} session on ${formatDate(input.date)}`
    : `on ${formatDate(input.date)}`;

  const absent = input.students.filter((s) => s.status === "absent");
  const notAbsentKeys = input.students
    .filter((s) => s.status !== "absent")
    .map((s) => absenceAlertKey(input.date, input.session, s.studentId));

  // Alerts withdrawn earlier that this save brings back: they must read as new again.
  const returning = absent.length
    ? await Notification.find({
        organizationId: input.orgId,
        sourceKey: { $in: absent.map((s) => absenceAlertKey(input.date, input.session, s.studentId)) },
        isActive: false
      })
        .select("_id")
        .lean()
    : [];

  const ops: AnyBulkWriteOperation<INotification>[] = [];
  for (const student of absent) {
    const sourceKey = absenceAlertKey(input.date, input.session, student.studentId);
    // Brings back an alert that was withdrawn, as new (so the parent sees it again).
    ops.push({
      updateOne: {
        filter: { organizationId: input.orgId, sourceKey, isActive: false },
        update: { $set: { isActive: true, publishedAt: now } }
      }
    });
    // Creates it the first time; leaves an active one exactly as it is.
    ops.push({
      updateOne: {
        filter: { organizationId: input.orgId, sourceKey },
        update: {
          $setOnInsert: {
            organizationId: input.orgId,
            sourceKey,
            type: "attendance",
            title: `${student.name} was marked absent`,
            body: `${student.name} was marked absent ${when}. If this is wrong, please contact the school.`,
            studentIds: [new Types.ObjectId(student.studentId)],
            createdBy: input.markedBy,
            publishedAt: now,
            isActive: true
          }
        },
        upsert: true
      }
    });
  }
  if (notAbsentKeys.length > 0) {
    ops.push({
      updateMany: {
        filter: { organizationId: input.orgId, sourceKey: { $in: notAbsentKeys }, isActive: true },
        update: { $set: { isActive: false } }
      }
    });
  }
  if (ops.length === 0) return;

  try {
    await Notification.bulkWrite(ops, { ordered: false });
  } catch (error) {
    // Two saves at the same moment can both try to create the same alert; the unique
    // sourceKey index keeps one. Anything else is a real failure.
    const writeErrors = (error as { writeErrors?: Array<{ code?: number }> }).writeErrors;
    const onlyDuplicates =
      (error as { code?: number }).code === 11000 ||
      (Array.isArray(writeErrors) && writeErrors.length > 0 && writeErrors.every((e) => e.code === 11000));
    if (!onlyDuplicates) throw error;
  }
  if (returning.length > 0) {
    await NotificationRead.deleteMany({ notificationId: { $in: returning.map((n) => n._id) } });
  }
};
