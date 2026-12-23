import { Router, type Response } from "express";
import { Types } from "mongoose";

import { auth, type AuthenticatedRequest } from "../../middleware/auth";
import { orgScope } from "../../middleware/orgScope";
import { isOrgAdmin } from "../../middleware/roleCheck";
import { ClassAssignment } from "../../models/ClassAssignment";
import { Student } from "../../models/Student";
import { SubstituteAssignment } from "../../models/SubstituteAssignment";
import { User } from "../../models/User";
import {
  classLabel,
  isActiveTeacher,
  loadSchoolContext,
  parseClassRef,
  schoolClasses,
  type SchoolContext
} from "../../services/classAccess";
import { asyncHandler } from "../../utils/asyncHandler";
import { getScopedOrganizationId } from "../../utils/orgFilter";
import { daysBetween, isSchoolDate, schoolToday } from "../../utils/schoolDate";

/**
 * Class teachers, subject teachers and substitutes, managed by the school's org admin.
 * Mounted at /api/org/classes. Assignments belong to the school's current academic year.
 */
export const orgClassesRouter = Router();

const guard = [auth, orgScope, isOrgAdmin] as const;

const MAX_SUBSTITUTE_DAYS = 60;
const MAX_SUBJECT = 60;
const MAX_REASON = 200;

const badRequest = (res: Response, message: string, code = "VALIDATION"): void => {
  res.status(400).json({ success: false, data: null, message, code });
};

const notFound = (res: Response, message: string): void => {
  res.status(404).json({ success: false, data: null, message });
};

const contextFor = async (req: AuthenticatedRequest, res: Response): Promise<SchoolContext | null> => {
  const ctx = await loadSchoolContext(getScopedOrganizationId(req, res)!);
  if (!ctx) notFound(res, "Organization not found");
  return ctx;
};

const sectionKey = (grade: string, section: string): string => `${grade}\u0000${section}`;

/**
 * GET /api/org/classes — every class with its class teacher, subject teachers, current and
 * upcoming substitutes and number of active students, plus the school's teachers to pick from.
 */
orgClassesRouter.get(
  "/",
  ...guard,
  asyncHandler(async (req, res) => {
    const ctx = await contextFor(req as AuthenticatedRequest, res);
    if (!ctx) return;
    const today = schoolToday();

    const [assignments, substitutes, teachers, counts] = await Promise.all([
      ClassAssignment.find({ organizationId: ctx.orgId, academicYear: ctx.academicYear }).lean(),
      SubstituteAssignment.find({ organizationId: ctx.orgId, toDate: { $gte: today } })
        .sort({ fromDate: 1 })
        .lean(),
      User.find({ organizationId: ctx.orgId, role: "staff", staffRole: "teacher" })
        .select("name isActive staffProfile.employeeId")
        .sort({ name: 1 })
        .lean(),
      Student.aggregate<{ _id: { grade: string; section: string | null }; count: number }>([
        { $match: { organizationId: ctx.orgId, status: "active" } },
        { $group: { _id: { grade: "$grade", section: "$section" }, count: { $sum: 1 } } }
      ])
    ]);

    const teacherById = new Map(teachers.map((t) => [String(t._id), t]));
    const teacherView = (id: Types.ObjectId) => {
      const t = teacherById.get(String(id));
      return { _id: String(id), name: t?.name ?? "Removed teacher", isActive: Boolean(t?.isActive) };
    };
    const countBy = new Map<string, number>();
    for (const row of counts) {
      const k = sectionKey(row._id.grade, row._id.section ?? "");
      countBy.set(k, (countBy.get(k) ?? 0) + row.count);
    }

    const classes = schoolClasses(ctx.gradeConfig).map((ref) => {
      const k = sectionKey(ref.grade, ref.section);
      const mine = assignments.filter((a) => sectionKey(a.grade, a.section) === k);
      const classTeacher = mine.find((a) => a.kind === "classTeacher");
      return {
        grade: ref.grade,
        section: ref.section,
        label: classLabel(ref),
        studentCount: countBy.get(k) ?? 0,
        classTeacher: classTeacher ? teacherView(classTeacher.teacherId) : null,
        subjectTeachers: mine
          .filter((a) => a.kind === "subjectTeacher")
          .map((a) => ({ _id: String(a._id), subject: a.subject ?? "", teacher: teacherView(a.teacherId) }))
          .sort((a, b) => a.subject.localeCompare(b.subject)),
        substitutes: substitutes
          .filter((s) => sectionKey(s.grade, s.section) === k)
          .map((s) => ({
            _id: String(s._id),
            teacher: teacherView(s.teacherId),
            fromDate: s.fromDate,
            toDate: s.toDate,
            reason: s.reason ?? null,
            current: s.fromDate <= today
          }))
      };
    });

    res.json({
      success: true,
      data: {
        academicYear: ctx.academicYear,
        today,
        classes,
        teachers: teachers
          .filter((t) => t.isActive)
          .map((t) => ({
            _id: String(t._id),
            name: t.name,
            employeeId: t.staffProfile?.employeeId ?? null
          }))
      },
      message: "Classes"
    });
  })
);

/** PUT /api/org/classes/class-teacher { grade, section, teacherId | null } — sets or clears it. */
orgClassesRouter.put(
  "/class-teacher",
  ...guard,
  asyncHandler(async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const ctx = await contextFor(authReq, res);
    if (!ctx) return;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const ref = parseClassRef(ctx.gradeConfig, body.grade, body.section);
    if (!ref) return badRequest(res, "Choose one of the school's classes");

    const where = { organizationId: ctx.orgId, academicYear: ctx.academicYear, ...ref, kind: "classTeacher" as const };
    if (body.teacherId === null || body.teacherId === "") {
      await ClassAssignment.deleteOne(where);
      res.json({ success: true, data: null, message: `Class teacher removed from ${classLabel(ref)}` });
      return;
    }
    const teacherId = typeof body.teacherId === "string" ? body.teacherId : "";
    if (!(await isActiveTeacher(ctx.orgId, teacherId))) {
      return badRequest(res, "Choose an active staff member with the Teacher role", "NOT_A_TEACHER");
    }
    await ClassAssignment.findOneAndUpdate(
      where,
      {
        $set: { teacherId: new Types.ObjectId(teacherId), createdBy: new Types.ObjectId(authReq.user!.userId) }
      },
      { upsert: true, runValidators: true }
    );
    res.json({ success: true, data: null, message: `Class teacher set for ${classLabel(ref)}` });
  })
);

/** POST /api/org/classes/subject-teachers { grade, section, teacherId, subject } */
orgClassesRouter.post(
  "/subject-teachers",
  ...guard,
  asyncHandler(async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const ctx = await contextFor(authReq, res);
    if (!ctx) return;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const ref = parseClassRef(ctx.gradeConfig, body.grade, body.section);
    if (!ref) return badRequest(res, "Choose one of the school's classes");
    const subject = typeof body.subject === "string" ? body.subject.trim() : "";
    if (!subject || subject.length > MAX_SUBJECT) {
      return badRequest(res, `Enter the subject (up to ${MAX_SUBJECT} characters)`);
    }
    const teacherId = typeof body.teacherId === "string" ? body.teacherId : "";
    if (!(await isActiveTeacher(ctx.orgId, teacherId))) {
      return badRequest(res, "Choose an active staff member with the Teacher role", "NOT_A_TEACHER");
    }
    try {
      const created = await ClassAssignment.create({
        organizationId: ctx.orgId,
        academicYear: ctx.academicYear,
        ...ref,
        teacherId,
        kind: "subjectTeacher",
        subject,
        createdBy: authReq.user!.userId
      });
      res.status(201).json({ success: true, data: { _id: String(created._id) }, message: "Subject teacher added" });
    } catch (error) {
      if ((error as { code?: number }).code === 11000) {
        return badRequest(res, "This teacher already takes this subject in this class", "DUPLICATE");
      }
      throw error;
    }
  })
);

/** POST /api/org/classes/subject-teachers/bulk { teacherId, subject, classes: [{ grade, section }] } */
orgClassesRouter.post(
  "/subject-teachers/bulk",
  ...guard,
  asyncHandler(async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const ctx = await loadSchoolContext(getScopedOrganizationId(authReq, res)!);
    if (!ctx) return notFound(res, "School not found");

    const body = req.body as {
      teacherId?: unknown;
      subject?: unknown;
      classes?: Array<{ grade?: unknown; section?: unknown }>;
    };
    const teacherId = typeof body.teacherId === "string" ? body.teacherId.trim() : "";
    const subject = typeof body.subject === "string" ? body.subject.trim() : "";
    if (!subject || subject.length > 60) {
      return badRequest(res, "Enter a subject name (up to 60 characters)");
    }
    if (!(await isActiveTeacher(ctx.orgId, teacherId))) {
      return badRequest(res, "Choose an active staff member with the Teacher role", "NOT_A_TEACHER");
    }
    if (!Array.isArray(body.classes) || body.classes.length === 0) {
      return badRequest(res, "Select at least one class");
    }

    let added = 0;
    let skipped = 0;
    for (const item of body.classes) {
      const ref = parseClassRef(ctx.gradeConfig, item.grade, item.section);
      if (!ref) continue;
      try {
        await ClassAssignment.create({
          organizationId: ctx.orgId,
          academicYear: ctx.academicYear,
          ...ref,
          teacherId,
          kind: "subjectTeacher",
          subject,
          createdBy: authReq.user!.userId
        });
        added += 1;
      } catch (error) {
        if ((error as { code?: number }).code === 11000) {
          skipped += 1;
        } else {
          throw error;
        }
      }
    }

    res.status(201).json({
      success: true,
      data: { added, skipped },
      message:
        added > 0
          ? `Assigned ${subject} to ${added} ${added === 1 ? "class" : "classes"}${skipped ? ` (${skipped} already assigned)` : ""}`
          : "Already assigned to all selected classes"
    });
  })
);

/** DELETE /api/org/classes/subject-teachers/:id */
orgClassesRouter.delete(
  "/subject-teachers/:id",
  ...guard,
  asyncHandler(async (req, res) => {
    const orgId = getScopedOrganizationId(req as AuthenticatedRequest, res)!;
    const id = String(req.params.id);
    if (!Types.ObjectId.isValid(id)) return notFound(res, "Subject teacher not found");
    const result = await ClassAssignment.deleteOne({ _id: id, organizationId: orgId, kind: "subjectTeacher" });
    if (result.deletedCount === 0) return notFound(res, "Subject teacher not found");
    res.json({ success: true, data: null, message: "Subject teacher removed" });
  })
);

/**
 * POST /api/org/classes/substitutes { grade, section, teacherId, fromDate, toDate, reason? }
 * A teacher covers the class on those days (inclusive). One substitute per class per day.
 */
orgClassesRouter.post(
  "/substitutes",
  ...guard,
  asyncHandler(async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const ctx = await contextFor(authReq, res);
    if (!ctx) return;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const ref = parseClassRef(ctx.gradeConfig, body.grade, body.section);
    if (!ref) return badRequest(res, "Choose one of the school's classes");

    const { fromDate, toDate } = body;
    if (!isSchoolDate(fromDate) || !isSchoolDate(toDate)) {
      return badRequest(res, "Choose the first and last day of cover");
    }
    const today = schoolToday();
    if (fromDate < today) return badRequest(res, "Cover cannot start in the past");
    if (toDate < fromDate) return badRequest(res, "The last day must be on or after the first day");
    if (daysBetween(fromDate, toDate) + 1 > MAX_SUBSTITUTE_DAYS) {
      return badRequest(res, `Cover can be up to ${MAX_SUBSTITUTE_DAYS} days at a time`);
    }
    const reason = typeof body.reason === "string" ? body.reason.trim() : "";
    if (reason.length > MAX_REASON) return badRequest(res, `Reason can be up to ${MAX_REASON} characters`);

    const teacherId = typeof body.teacherId === "string" ? body.teacherId : "";
    if (!(await isActiveTeacher(ctx.orgId, teacherId))) {
      return badRequest(res, "Choose an active staff member with the Teacher role", "NOT_A_TEACHER");
    }
    const isClassTeacher = await ClassAssignment.exists({
      organizationId: ctx.orgId,
      academicYear: ctx.academicYear,
      ...ref,
      kind: "classTeacher",
      teacherId
    });
    if (isClassTeacher) {
      return badRequest(res, "This teacher is already the class teacher of this class", "IS_CLASS_TEACHER");
    }
    const overlap = await SubstituteAssignment.findOne({
      organizationId: ctx.orgId,
      ...ref,
      fromDate: { $lte: toDate },
      toDate: { $gte: fromDate }
    })
      .select("fromDate toDate")
      .lean();
    if (overlap) {
      return badRequest(
        res,
        `${classLabel(ref)} already has a substitute from ${overlap.fromDate} to ${overlap.toDate}`,
        "OVERLAP"
      );
    }

    const created = await SubstituteAssignment.create({
      organizationId: ctx.orgId,
      academicYear: ctx.academicYear,
      ...ref,
      teacherId,
      fromDate,
      toDate,
      ...(reason ? { reason } : {}),
      createdBy: authReq.user!.userId
    });
    res.status(201).json({ success: true, data: { _id: String(created._id) }, message: "Substitute assigned" });
  })
);

/** DELETE /api/org/classes/substitutes/:id — ends the cover at once. */
orgClassesRouter.delete(
  "/substitutes/:id",
  ...guard,
  asyncHandler(async (req, res) => {
    const orgId = getScopedOrganizationId(req as AuthenticatedRequest, res)!;
    const id = String(req.params.id);
    if (!Types.ObjectId.isValid(id)) return notFound(res, "Substitute not found");
    const result = await SubstituteAssignment.deleteOne({ _id: id, organizationId: orgId });
    if (result.deletedCount === 0) return notFound(res, "Substitute not found");
    res.json({ success: true, data: null, message: "Substitute removed" });
  })
);
