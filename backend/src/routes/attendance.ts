import { Router, type Response } from "express";
import { Types } from "mongoose";

import {
  ATTENDANCE_STATUSES,
  parseAttendanceSettings,
  scheduleSessionsPerDay,
  sessionsOn,
  sessionsPerDayOn,
  type AttendanceSession,
  type AttendanceStatus
} from "../config/attendance";
import { auth, type AuthenticatedRequest } from "../middleware/auth";
import { orgScope } from "../middleware/orgScope";
import { isOrgAdmin, isOrgAdminOrStaff } from "../middleware/roleCheck";
import { AttendanceRecord, type AttendanceMarkerRole, type IAttendanceRecord } from "../models/AttendanceRecord";
import { ClassAssignment } from "../models/ClassAssignment";
import { Organization } from "../models/Organization";
import { Student } from "../models/Student";
import { SubstituteAssignment } from "../models/SubstituteAssignment";
import { User } from "../models/User";
import { syncAbsenceAlerts } from "../services/attendanceAlerts";
import {
  canMarkAs,
  classLabel,
  classStudentFilter,
  hasAnyRole,
  isActiveTeacher,
  loadSchoolContext,
  parseClassRef,
  schoolClasses,
  sortClasses,
  teacherClasses,
  teacherRoleInClass,
  type ClassRef,
  type SchoolContext
} from "../services/classAccess";
import { asyncHandler } from "../utils/asyncHandler";
import { generateTemplate, type TemplateHeader } from "../utils/excelParser";
import { getScopedOrganizationId } from "../utils/orgFilter";
import { isSchoolDate, monthRange, schoolToday, weekdayOf } from "../utils/schoolDate";

/**
 * Attendance: the school's settings, teachers marking their classes, and the admin's
 * overview and monthly summary. Mounted at /api/attendance.
 *
 * Who may mark a class on a date:
 * - the org admin, any day up to today (also a weekly off day, for a special working day);
 * - the class teacher, or the substitute covering that day, on today only and not on a
 *   weekly off day. Subject teachers can view their classes but not mark them.
 */
export const attendanceRouter = Router();

const adminGuard = [auth, orgScope, isOrgAdmin] as const;
const memberGuard = [auth, orgScope, isOrgAdminOrStaff()] as const;

type MarkAs = AttendanceMarkerRole;

const fail = (res: Response, status: number, message: string, code: string): void => {
  res.status(status).json({ success: false, data: null, message, code });
};

const contextFor = async (req: AuthenticatedRequest, res: Response): Promise<SchoolContext | null> => {
  const ctx = await loadSchoolContext(getScopedOrganizationId(req, res)!);
  if (!ctx) fail(res, 404, "Organization not found", "NOT_FOUND");
  return ctx;
};

const isOffDay = (ctx: SchoolContext, date: string): boolean =>
  ctx.attendance.weeklyOffDays.includes(weekdayOf(date));

const parseSession = (ctx: SchoolContext, date: string, value: unknown): AttendanceSession | null => {
  const sessions = sessionsOn(ctx.attendance, date);
  if (value === undefined || value === "") return sessions[0].key;
  return sessions.find((s) => s.key === value)?.key ?? null;
};

interface Access {
  canView: boolean;
  markAs: MarkAs | null;
}

/** What the signed-in user may do with a class on a date. */
const accessTo = async (
  req: AuthenticatedRequest,
  ctx: SchoolContext,
  ref: ClassRef,
  date: string
): Promise<Access> => {
  const user = req.user!;
  if (user.role === "orgAdmin") return { canView: true, markAs: "admin" };
  if (user.role !== "staff" || !(await isActiveTeacher(ctx.orgId, user.userId))) {
    return { canView: false, markAs: null };
  }
  const role = await teacherRoleInClass(ctx, user.userId, ref, date);
  return { canView: hasAnyRole(role), markAs: canMarkAs(role) };
};

/** Whether attendance can be saved, and if not, why (shown to the user as is). */
const editState = (
  ctx: SchoolContext,
  markAs: MarkAs | null,
  date: string,
  today: string
): { canEdit: boolean; reason: string | null; code: string | null } => {
  if (date > today) {
    return { canEdit: false, reason: "Attendance can't be marked for a future date", code: "FUTURE_DATE" };
  }
  if (!markAs) {
    return {
      canEdit: false,
      reason: "Only the class teacher or the day's substitute can mark attendance",
      code: "VIEW_ONLY"
    };
  }
  if (markAs !== "admin" && isOffDay(ctx, date)) {
    return { canEdit: false, reason: "This is a weekly off day for the school", code: "OFF_DAY" };
  }
  if (markAs !== "admin" && date !== today) {
    return { canEdit: false, reason: "Past days can be changed only by the school admin", code: "PAST_DAY" };
  }
  return { canEdit: true, reason: null, code: null };
};

const recordKey = (ctx: SchoolContext, ref: ClassRef, date: string, session: AttendanceSession) => ({
  organizationId: ctx.orgId,
  grade: ref.grade,
  section: ref.section,
  date,
  session
});

const recordMeta = (record: IAttendanceRecord | null) =>
  record
    ? {
        markedByName: record.markedByName,
        markedByRole: record.markedByRole,
        markedAt: record.markedAt,
        updatedByName: record.updatedByName ?? null,
        updatedByRole: record.updatedByRole ?? null,
        updatedAt: record.updatedByName ? record.updatedAt : null
      }
    : null;

interface ClassStudent {
  _id: string;
  name: string;
  admissionNo: string | null;
  /** False for a student who has left the class since this attendance was taken. */
  inClass: boolean;
}

/**
 * The students attendance is taken for: the class's active students, plus anyone already
 * in the saved record (a student who has since left keeps their past marks).
 */
const studentsFor = async (
  ctx: SchoolContext,
  ref: ClassRef,
  record: Pick<IAttendanceRecord, "entries"> | null
): Promise<ClassStudent[]> => {
  const active = await Student.find(classStudentFilter(ctx.orgId, ref))
    .select("name admissionNo")
    .lean();
  const activeIds = new Set(active.map((s) => String(s._id)));
  const missing = (record?.entries ?? [])
    .map((e) => String(e.studentId))
    .filter((id) => !activeIds.has(id));
  const former = missing.length
    ? await Student.find({ organizationId: ctx.orgId, _id: { $in: missing } }).select("name admissionNo").lean()
    : [];
  return [
    ...active.map((s) => ({ _id: String(s._id), name: s.name, admissionNo: s.admissionNo ?? null, inClass: true })),
    ...former.map((s) => ({ _id: String(s._id), name: s.name, admissionNo: s.admissionNo ?? null, inClass: false }))
  ].sort((a, b) => a.name.localeCompare(b.name));
};

// ---------------------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------------------

/** GET /api/attendance/settings — how this school takes attendance. */
attendanceRouter.get(
  "/settings",
  ...memberGuard,
  asyncHandler(async (req, res) => {
    const ctx = await contextFor(req as AuthenticatedRequest, res);
    if (!ctx) return;
    res.json({
      success: true,
      data: { ...ctx.attendance, today: schoolToday(), academicYear: ctx.academicYear },
      message: "Attendance settings"
    });
  })
);

/** PUT /api/attendance/settings { sessionsPerDay, morningLabel, afternoonLabel, weeklyOffDays } */
attendanceRouter.put(
  "/settings",
  ...adminGuard,
  asyncHandler(async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const parsed = parseAttendanceSettings((req.body ?? {}) as Record<string, unknown>);
    if (!parsed.ok) return fail(res, 400, parsed.message, "VALIDATION");
    const current = await contextFor(authReq, res);
    if (!current) return;
    // A change between once and twice a day starts tomorrow, so today's sheets stay as marked.
    const mode = scheduleSessionsPerDay(current.attendance, parsed.value.sessionsPerDay, schoolToday());
    await Organization.updateOne(
      { _id: current.orgId },
      { $set: { attendance: { ...parsed.value, ...mode } } },
      { runValidators: true }
    );
    const ctx = await contextFor(authReq, res);
    if (!ctx) return;
    res.json({ success: true, data: { ...ctx.attendance, today: schoolToday() }, message: "Attendance settings saved" });
  })
);

// ---------------------------------------------------------------------------------------
// Teachers
// ---------------------------------------------------------------------------------------

/** GET /api/attendance/my-classes?date= — the classes a teacher works with on a date. */
attendanceRouter.get(
  "/my-classes",
  ...memberGuard,
  asyncHandler(async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const ctx = await contextFor(authReq, res);
    if (!ctx) return;
    const today = schoolToday();
    const date = req.query.date === undefined ? today : req.query.date;
    if (!isSchoolDate(date)) return fail(res, 400, "Choose a valid date", "VALIDATION");

    const sessions = sessionsOn(ctx.attendance, date);
    const base = { date, today, offDay: isOffDay(ctx, date), sessions };
    if (authReq.user!.role !== "staff" || !(await isActiveTeacher(ctx.orgId, authReq.user!.userId))) {
      res.json({ success: true, data: { ...base, classes: [] }, message: "My classes" });
      return;
    }

    const mine = sortClasses(ctx.gradeConfig, [...(await teacherClasses(ctx, authReq.user!.userId, date)).values()]);
    const [records, counts] = await Promise.all([
      mine.length
        ? AttendanceRecord.find({
            organizationId: ctx.orgId,
            date,
            $or: mine.map((c) => ({ grade: c.grade, section: c.section }))
          })
            .select("grade section session markedByName entries.status")
            .lean()
        : [],
      Promise.all(mine.map((c) => Student.countDocuments(classStudentFilter(ctx.orgId, c))))
    ]);

    const classes = mine.map((c, index) => ({
      grade: c.grade,
      section: c.section,
      label: classLabel(c),
      classTeacher: c.classTeacher,
      subjects: c.subjects,
      substituteUntil: c.substituteUntil,
      canMark: canMarkAs(c) !== null,
      studentCount: counts[index],
      sessions: sessions.map((s) => {
        const record = records.find((r) => r.grade === c.grade && r.section === c.section && r.session === s.key);
        return {
          key: s.key,
          label: s.label,
          marked: Boolean(record),
          markedByName: record?.markedByName ?? null,
          absent: record ? record.entries.filter((e) => e.status === "absent").length : null
        };
      })
    }));
    res.json({ success: true, data: { ...base, classes }, message: "My classes" });
  })
);

/** GET /api/attendance/class?grade=&section=&date=&session= — one class's attendance sheet. */
attendanceRouter.get(
  "/class",
  ...memberGuard,
  asyncHandler(async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const ctx = await contextFor(authReq, res);
    if (!ctx) return;
    const ref = parseClassRef(ctx.gradeConfig, req.query.grade, req.query.section);
    if (!ref) return fail(res, 400, "Choose one of the school's classes", "VALIDATION");
    const today = schoolToday();
    const date = req.query.date === undefined ? today : req.query.date;
    if (!isSchoolDate(date)) return fail(res, 400, "Choose a valid date", "VALIDATION");
    const session = parseSession(ctx, date, req.query.session);
    if (!session) return fail(res, 400, "Choose one of the school's attendance sessions", "VALIDATION");

    const access = await accessTo(authReq, ctx, ref, date);
    if (!access.canView) return fail(res, 403, "You are not assigned to this class", "NOT_YOUR_CLASS");

    const record = await AttendanceRecord.findOne(recordKey(ctx, ref, date, session));
    // A fresh afternoon sheet starts from the morning's marks.
    const morning =
      !record && session === "pm"
        ? await AttendanceRecord.findOne(recordKey(ctx, ref, date, "am")).select("entries").lean()
        : null;
    const marks = new Map<string, AttendanceStatus>(
      (record ?? morning)?.entries.map((e) => [String(e.studentId), e.status]) ?? []
    );
    const students = await studentsFor(ctx, ref, record);
    const edit = editState(ctx, access.markAs, date, today);

    res.json({
      success: true,
      data: {
        class: { ...ref, label: classLabel(ref) },
        date,
        today,
        session,
        sessions: sessionsOn(ctx.attendance, date),
        offDay: isOffDay(ctx, date),
        canEdit: edit.canEdit,
        reason: edit.reason,
        markAs: access.markAs,
        record: recordMeta(record),
        prefilledFrom: morning ? "am" : null,
        students: students.map((s) => ({ ...s, status: marks.get(s._id) ?? null }))
      },
      message: "Class attendance"
    });
  })
);

/**
 * PUT /api/attendance/class { grade, section, date, session, entries: [{ studentId, status }] }
 * Saves the whole sheet; every student of the class must be included.
 */
attendanceRouter.put(
  "/class",
  ...memberGuard,
  asyncHandler(async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const ctx = await contextFor(authReq, res);
    if (!ctx) return;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const ref = parseClassRef(ctx.gradeConfig, body.grade, body.section);
    if (!ref) return fail(res, 400, "Choose one of the school's classes", "VALIDATION");
    const date = body.date;
    if (!isSchoolDate(date)) return fail(res, 400, "Choose a valid date", "VALIDATION");
    const session = parseSession(ctx, date, body.session);
    if (!session || body.session === undefined) {
      return fail(res, 400, "Choose one of the school's attendance sessions", "VALIDATION");
    }

    const access = await accessTo(authReq, ctx, ref, date);
    if (!access.canView) return fail(res, 403, "You are not assigned to this class", "NOT_YOUR_CLASS");
    const edit = editState(ctx, access.markAs, date, schoolToday());
    if (!edit.canEdit) return fail(res, 403, edit.reason!, edit.code!);

    if (!Array.isArray(body.entries)) return fail(res, 400, "Send a status for every student", "VALIDATION");
    const entries: { studentId: string; status: AttendanceStatus }[] = [];
    const seen = new Set<string>();
    for (const raw of body.entries as unknown[]) {
      const entry = (raw ?? {}) as Record<string, unknown>;
      const studentId = typeof entry.studentId === "string" ? entry.studentId : "";
      const status = entry.status as AttendanceStatus;
      if (!Types.ObjectId.isValid(studentId) || !ATTENDANCE_STATUSES.includes(status)) {
        return fail(res, 400, "Each student needs a valid status", "VALIDATION");
      }
      if (seen.has(studentId)) return fail(res, 400, "A student appears twice", "VALIDATION");
      seen.add(studentId);
      entries.push({ studentId, status });
    }

    const key = recordKey(ctx, ref, date, session);
    const existing = await AttendanceRecord.findOne(key).select("entries").lean();
    const students = await studentsFor(ctx, ref, existing);
    const expected = new Set(students.map((s) => s._id));
    if (expected.size !== seen.size || [...seen].some((id) => !expected.has(id))) {
      return fail(res, 409, "The class list has changed. Reload and mark again.", "STUDENTS_CHANGED");
    }

    const markAs = access.markAs!;
    const actor = { id: new Types.ObjectId(authReq.user!.userId), name: authReq.user!.name };
    const update = {
      $set: {
        academicYear: ctx.academicYear,
        entries: entries.map((e) => ({ studentId: new Types.ObjectId(e.studentId), status: e.status })),
        ...(existing ? { updatedBy: actor.id, updatedByName: actor.name, updatedByRole: markAs } : {})
      },
      $setOnInsert: { markedBy: actor.id, markedByName: actor.name, markedByRole: markAs, markedAt: new Date() }
    };
    const save = () => AttendanceRecord.findOneAndUpdate(key, update, { upsert: true, new: true, runValidators: true });
    let record: IAttendanceRecord | null;
    try {
      record = await save();
    } catch (error) {
      // Two saves of a new sheet at the same moment: the second one updates the first.
      if ((error as { code?: number }).code !== 11000) throw error;
      record = await save();
    }

    const names = new Map(students.map((s) => [s._id, s.name]));
    await syncAbsenceAlerts({
      orgId: ctx.orgId,
      date,
      session,
      sessionName:
        sessionsPerDayOn(ctx.attendance, date) === 2
          ? sessionsOn(ctx.attendance, date).find((s) => s.key === session)?.label ?? null
          : null,
      students: entries.map((e) => ({ studentId: e.studentId, name: names.get(e.studentId) ?? "Your child", status: e.status })),
      markedBy: actor.id
    });

    const count = (status: AttendanceStatus) => entries.filter((e) => e.status === status).length;
    res.json({
      success: true,
      data: {
        record: recordMeta(record),
        counts: { present: count("present"), absent: count("absent"), late: count("late"), leave: count("leave") }
      },
      message: "Attendance saved"
    });
  })
);

// ---------------------------------------------------------------------------------------
// Admin views
// ---------------------------------------------------------------------------------------

/** GET /api/attendance/overview?date= — every class: marked or not, and the day's counts. */
attendanceRouter.get(
  "/overview",
  ...adminGuard,
  asyncHandler(async (req, res) => {
    const ctx = await contextFor(req as AuthenticatedRequest, res);
    if (!ctx) return;
    const today = schoolToday();
    const date = req.query.date === undefined ? today : req.query.date;
    if (!isSchoolDate(date)) return fail(res, 400, "Choose a valid date", "VALIDATION");

    const classes = schoolClasses(ctx.gradeConfig);
    const sessions = sessionsOn(ctx.attendance, date);
    const [records, assignments, substitutes, counts] = await Promise.all([
      AttendanceRecord.find({ organizationId: ctx.orgId, date }).select("grade section session markedByName entries.status").lean(),
      ClassAssignment.find({ organizationId: ctx.orgId, academicYear: ctx.academicYear, kind: "classTeacher" }).lean(),
      SubstituteAssignment.find({ organizationId: ctx.orgId, fromDate: { $lte: date }, toDate: { $gte: date } }).lean(),
      Student.aggregate<{ _id: { grade: string; section: string | null }; count: number }>([
        { $match: { organizationId: ctx.orgId, status: "active" } },
        { $group: { _id: { grade: "$grade", section: "$section" }, count: { $sum: 1 } } }
      ])
    ]);
    const teacherIds = [...assignments, ...substitutes].map((a) => a.teacherId);
    const teachers = new Map(
      (await User.find({ _id: { $in: teacherIds } }).select("name").lean()).map((t) => [String(t._id), t.name])
    );
    const same = (a: { grade: string; section?: string | null }, b: ClassRef) =>
      a.grade === b.grade && (a.section ?? "") === b.section;

    const rows = classes.map((ref) => {
      const ct = assignments.find((a) => same(a, ref));
      const sub = substitutes.find((s) => same(s, ref));
      return {
        grade: ref.grade,
        section: ref.section,
        label: classLabel(ref),
        studentCount: counts.filter((c) => same(c._id, ref)).reduce((sum, c) => sum + c.count, 0),
        classTeacher: ct ? teachers.get(String(ct.teacherId)) ?? null : null,
        substitute: sub ? teachers.get(String(sub.teacherId)) ?? null : null,
        sessions: sessions.map((s) => {
          const record = records.find((r) => same(r, ref) && r.session === s.key);
          const by = (status: AttendanceStatus) => record?.entries.filter((e) => e.status === status).length ?? 0;
          return {
            key: s.key,
            label: s.label,
            marked: Boolean(record),
            markedByName: record?.markedByName ?? null,
            counts: record ? { present: by("present"), absent: by("absent"), late: by("late"), leave: by("leave") } : null
          };
        })
      };
    });

    res.json({
      success: true,
      data: { date, today, offDay: isOffDay(ctx, date), sessions, classes: rows },
      message: "Attendance overview"
    });
  })
);

interface StudentSummary {
  _id: string;
  name: string;
  admissionNo: string | null;
  inClass: boolean;
  marked: number;
  present: number;
  absent: number;
  late: number;
  leave: number;
  percentage: number | null;
}

/** Per-student totals for a class over a month. */
const monthSummary = async (ctx: SchoolContext, ref: ClassRef, from: string, to: string) => {
  const records = await AttendanceRecord.find({
    organizationId: ctx.orgId,
    grade: ref.grade,
    section: ref.section,
    date: { $gte: from, $lte: to }
  })
    .select("entries")
    .lean();
  const merged = { entries: records.flatMap((r) => r.entries) };
  const students = await studentsFor(ctx, ref, merged);
  const byId = new Map<string, StudentSummary>(
    students.map((s) => [
      s._id,
      { ...s, marked: 0, present: 0, absent: 0, late: 0, leave: 0, percentage: null }
    ])
  );
  for (const entry of merged.entries) {
    const row = byId.get(String(entry.studentId));
    if (!row) continue;
    row.marked += 1;
    row[entry.status] += 1;
  }
  for (const row of byId.values()) {
    const attended = row.present + row.late;
    row.percentage = row.marked > 0 ? Math.round((attended / row.marked) * 1000) / 10 : null;
  }
  return { sessionsMarked: records.length, students: [...byId.values()] };
};

/** GET /api/attendance/summary?grade=&section=&month=YYYY-MM */
attendanceRouter.get(
  "/summary",
  ...adminGuard,
  asyncHandler(async (req, res) => {
    const ctx = await contextFor(req as AuthenticatedRequest, res);
    if (!ctx) return;
    const ref = parseClassRef(ctx.gradeConfig, req.query.grade, req.query.section);
    if (!ref) return fail(res, 400, "Choose one of the school's classes", "VALIDATION");
    const range = monthRange(req.query.month);
    if (!range) return fail(res, 400, "Choose a month", "VALIDATION");
    const summary = await monthSummary(ctx, ref, range.from, range.to);
    res.json({
      success: true,
      data: { class: { ...ref, label: classLabel(ref) }, month: req.query.month, ...summary },
      message: "Attendance summary"
    });
  })
);

/** GET /api/attendance/summary/export?grade=&section=&month=YYYY-MM — the summary as Excel. */
attendanceRouter.get(
  "/summary/export",
  ...adminGuard,
  asyncHandler(async (req, res) => {
    const ctx = await contextFor(req as AuthenticatedRequest, res);
    if (!ctx) return;
    const ref = parseClassRef(ctx.gradeConfig, req.query.grade, req.query.section);
    if (!ref) return fail(res, 400, "Choose one of the school's classes", "VALIDATION");
    const range = monthRange(req.query.month);
    if (!range) return fail(res, 400, "Choose a month", "VALIDATION");
    const month = String(req.query.month);
    const summary = await monthSummary(ctx, ref, range.from, range.to);

    const headers: TemplateHeader[] = [
      { key: "admissionNo", header: "Admission No", example: "" },
      { key: "name", header: "Name", example: "" },
      { key: "present", header: "Present", example: "" },
      { key: "late", header: "Late", example: "" },
      { key: "absent", header: "Absent", example: "" },
      { key: "leave", header: "On leave", example: "" },
      { key: "marked", header: "Sessions marked", example: "" },
      { key: "percentage", header: "Attendance %", example: "" }
    ];
    const rows = summary.students.map((s) => ({
      ...s,
      admissionNo: s.admissionNo ?? "",
      name: s.inClass ? s.name : `${s.name} (left class)`,
      percentage: s.percentage ?? ""
    }));
    const file = generateTemplate(headers, "Attendance", rows, `${ctx.orgName} — ${classLabel(ref)} — ${month}`);
    const safeLabel = classLabel(ref).replace(/[^A-Za-z0-9-]+/g, "_");
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="attendance_${safeLabel}_${month}.xlsx"`);
    res.send(file);
  })
);
