import { model, Schema, type Document, type Types } from "mongoose";

import {
  ATTENDANCE_SESSIONS,
  ATTENDANCE_STATUSES,
  type AttendanceSession,
  type AttendanceStatus
} from "../config/attendance";

/**
 * One class's attendance for one session of one day: a status for every student. There is
 * at most one record per class, date and session; saving again updates it.
 */
export type AttendanceMarkerRole = "classTeacher" | "substitute" | "admin";

export interface AttendanceEntry {
  studentId: Types.ObjectId;
  status: AttendanceStatus;
}

export interface IAttendanceRecord extends Document {
  organizationId: Types.ObjectId;
  academicYear: string;
  /** "YYYY-MM-DD" in the school's time zone. */
  date: string;
  session: AttendanceSession;
  grade: string;
  section: string;
  entries: AttendanceEntry[];
  markedBy: Types.ObjectId;
  markedByName: string;
  markedByRole: AttendanceMarkerRole;
  markedAt: Date;
  updatedBy?: Types.ObjectId;
  updatedByName?: string;
  updatedByRole?: AttendanceMarkerRole;
  createdAt: Date;
  updatedAt: Date;
}

const entrySchema = new Schema<AttendanceEntry>(
  {
    studentId: { type: Schema.Types.ObjectId, ref: "Student", required: true },
    status: { type: String, enum: ATTENDANCE_STATUSES, required: true }
  },
  { _id: false }
);

const MARKER_ROLES = ["classTeacher", "substitute", "admin"];

const attendanceRecordSchema = new Schema<IAttendanceRecord>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: "Organization", required: true },
    academicYear: { type: String, required: true },
    date: { type: String, required: true },
    session: { type: String, enum: ATTENDANCE_SESSIONS, required: true },
    grade: { type: String, required: true },
    section: { type: String, default: "" },
    entries: { type: [entrySchema], default: [] },
    markedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    markedByName: { type: String, required: true },
    markedByRole: { type: String, enum: MARKER_ROLES, required: true },
    markedAt: { type: Date, required: true },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User" },
    updatedByName: { type: String },
    updatedByRole: { type: String, enum: MARKER_ROLES }
  },
  { timestamps: true }
);

attendanceRecordSchema.index(
  { organizationId: 1, grade: 1, section: 1, date: 1, session: 1 },
  { unique: true }
);
attendanceRecordSchema.index({ organizationId: 1, date: 1 });
attendanceRecordSchema.index({ organizationId: 1, "entries.studentId": 1, date: 1 });

export const AttendanceRecord = model<IAttendanceRecord>("AttendanceRecord", attendanceRecordSchema);
