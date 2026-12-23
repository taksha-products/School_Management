import { Router } from "express";
import { Types } from "mongoose";

import { auth, type AuthenticatedRequest } from "../middleware/auth";
import { orgScope } from "../middleware/orgScope";
import { isOrgAdmin } from "../middleware/roleCheck";
import {
  EXAM_STATUSES,
  EXAM_TYPES,
  Exam,
  type ExamStatus,
  type ExamType,
  type IExamSubject
} from "../models/Exam";
import { StudentMark } from "../models/StudentMark";
import { loadSchoolContext } from "../services/classAccess";
import { asyncHandler } from "../utils/asyncHandler";
import { getScopedOrganizationId } from "../utils/orgFilter";

const examsRouter = Router();

const adminGuard = [auth, orgScope, isOrgAdmin] as const;

const parseSubjects = (
  raw: unknown,
  defaultMax: number,
  defaultPass: number
): IExamSubject[] => {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: IExamSubject[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const name = typeof obj.name === "string" ? obj.name.trim() : "";
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    const maxMarks = Number(obj.maxMarks ?? defaultMax);
    const passMarks = Number(obj.passMarks ?? defaultPass);
    if (!Number.isFinite(maxMarks) || maxMarks < 1 || maxMarks > 1000) continue;
    if (!Number.isFinite(passMarks) || passMarks < 0 || passMarks > maxMarks) continue;
    out.push({ name, maxMarks, passMarks, order: out.length });
  }
  return out;
};

/**
 * GET /api/exams?academicYear=
 * Lists all exams for the school in the current (or requested) academic year,
 * with a count of how many mark entries have been saved.
 */
examsRouter.get(
  "/",
  ...adminGuard,
  asyncHandler(async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const orgId = getScopedOrganizationId(authReq, res);
    if (!orgId) return;

    const ctx = await loadSchoolContext(orgId);
    if (!ctx) {
      res.status(404).json({ success: false, message: "School not found" });
      return;
    }

    const academicYear =
      typeof req.query.academicYear === "string" && req.query.academicYear.trim()
        ? req.query.academicYear.trim()
        : ctx.academicYear;

    const exams = await Exam.find({
      organizationId: ctx.orgId,
      academicYear
    })
      .sort({ createdAt: -1 })
      .lean();

    const examIds = exams.map((e) => e._id);
    const markStats =
      examIds.length > 0
        ? await StudentMark.aggregate<{ _id: Types.ObjectId; entries: number; students: Types.ObjectId[] }>([
            { $match: { organizationId: ctx.orgId, examId: { $in: examIds } } },
            {
              $group: {
                _id: "$examId",
                entries: { $sum: 1 },
                students: { $addToSet: "$studentId" }
              }
            }
          ])
        : [];

    const statsMap = new Map(
      markStats.map((s) => [String(s._id), { entries: s.entries, studentsMarked: s.students.length }])
    );

    res.json({
      success: true,
      data: {
        academicYear,
        grades: ctx.gradeConfig.grades.map((g) => g.label),
        exams: exams.map((e) => ({
          ...e,
          _id: String(e._id),
          stats: statsMap.get(String(e._id)) ?? { entries: 0, studentsMarked: 0 }
        }))
      }
    });
  })
);

/**
 * POST /api/exams
 * Creates a new exam (e.g. FA 1, FA 2, SA 1, SA 2).
 */
examsRouter.post(
  "/",
  ...adminGuard,
  asyncHandler(async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const orgId = getScopedOrganizationId(authReq, res);
    if (!orgId) return;

    const ctx = await loadSchoolContext(orgId);
    if (!ctx) {
      res.status(404).json({ success: false, message: "School not found" });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const name = typeof body.name === "string" ? body.name.trim() : "";
    if (!name) {
      res.status(400).json({ success: false, message: "Exam name is required" });
      return;
    }

    const type: ExamType = EXAM_TYPES.includes(body.type as ExamType)
      ? (body.type as ExamType)
      : "FA";
    const status: ExamStatus = EXAM_STATUSES.includes(body.status as ExamStatus)
      ? (body.status as ExamStatus)
      : "open";
    const defaultMaxMarks = Number(body.defaultMaxMarks ?? (type === "FA" ? 25 : 100));
    const defaultPassMarks = Number(
      body.defaultPassMarks ?? Math.round(defaultMaxMarks * 0.35)
    );
    if (!Number.isFinite(defaultMaxMarks) || defaultMaxMarks < 1 || defaultMaxMarks > 1000) {
      res.status(400).json({ success: false, message: "Max marks must be between 1 and 1000" });
      return;
    }
    if (!Number.isFinite(defaultPassMarks) || defaultPassMarks < 0 || defaultPassMarks > defaultMaxMarks) {
      res.status(400).json({ success: false, message: "Pass marks must be between 0 and max marks" });
      return;
    }

    const validGrades = new Set(ctx.gradeConfig.grades.map((g) => g.label));
    const applicableGrades = Array.isArray(body.applicableGrades)
      ? body.applicableGrades
          .map((g) => (typeof g === "string" ? g.trim() : ""))
          .filter((g) => validGrades.has(g))
      : [];

    const subjects = parseSubjects(body.subjects, defaultMaxMarks, defaultPassMarks);
    const academicYear =
      typeof body.academicYear === "string" && body.academicYear.trim()
        ? body.academicYear.trim()
        : ctx.academicYear;

    const existing = await Exam.findOne({
      organizationId: ctx.orgId,
      academicYear,
      name
    });
    if (existing) {
      res.status(409).json({ success: false, message: `An exam named "${name}" already exists for ${academicYear}` });
      return;
    }

    const exam = await Exam.create({
      organizationId: ctx.orgId,
      academicYear,
      name,
      type,
      term: typeof body.term === "string" ? body.term.trim() || undefined : undefined,
      applicableGrades,
      defaultMaxMarks,
      defaultPassMarks,
      subjects,
      startDate: typeof body.startDate === "string" ? body.startDate.trim() || undefined : undefined,
      endDate: typeof body.endDate === "string" ? body.endDate.trim() || undefined : undefined,
      status,
      publishedAt: status === "published" ? new Date() : undefined,
      createdBy: new Types.ObjectId(authReq.user!.userId),
      updatedBy: new Types.ObjectId(authReq.user!.userId)
    });

    res.status(201).json({ success: true, data: exam, message: `${exam.name} created` });
  })
);

/**
 * PUT /api/exams/:examId
 * Updates exam details, subjects, grades, or max/pass marks.
 */
examsRouter.put(
  "/:examId",
  ...adminGuard,
  asyncHandler(async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const orgId = getScopedOrganizationId(authReq, res);
    if (!orgId) return;

    const examId = String(req.params.examId);
    if (!Types.ObjectId.isValid(examId)) {
      res.status(400).json({ success: false, message: "Invalid exam id" });
      return;
    }

    const ctx = await loadSchoolContext(orgId);
    if (!ctx) {
      res.status(404).json({ success: false, message: "School not found" });
      return;
    }

    const exam = await Exam.findOne({ _id: examId, organizationId: ctx.orgId });
    if (!exam) {
      res.status(404).json({ success: false, message: "Exam not found" });
      return;
    }

    const body = req.body as Record<string, unknown>;
    if (typeof body.name === "string" && body.name.trim()) {
      exam.name = body.name.trim();
    }
    if (EXAM_TYPES.includes(body.type as ExamType)) {
      exam.type = body.type as ExamType;
    }
    if (typeof body.term === "string") {
      exam.term = body.term.trim() || undefined;
    }
    if (body.defaultMaxMarks !== undefined) {
      const m = Number(body.defaultMaxMarks);
      if (Number.isFinite(m) && m >= 1 && m <= 1000) exam.defaultMaxMarks = m;
    }
    if (body.defaultPassMarks !== undefined) {
      const p = Number(body.defaultPassMarks);
      if (Number.isFinite(p) && p >= 0 && p <= exam.defaultMaxMarks) exam.defaultPassMarks = p;
    }
    if (Array.isArray(body.applicableGrades)) {
      const validGrades = new Set(ctx.gradeConfig.grades.map((g) => g.label));
      exam.applicableGrades = body.applicableGrades
        .map((g) => (typeof g === "string" ? g.trim() : ""))
        .filter((g) => validGrades.has(g));
    }
    if (Array.isArray(body.subjects)) {
      exam.subjects = parseSubjects(body.subjects, exam.defaultMaxMarks, exam.defaultPassMarks);
    }
    if (typeof body.startDate === "string") {
      exam.startDate = body.startDate.trim() || undefined;
    }
    if (typeof body.endDate === "string") {
      exam.endDate = body.endDate.trim() || undefined;
    }
    exam.updatedBy = new Types.ObjectId(authReq.user!.userId);
    await exam.save();

    res.json({ success: true, data: exam, message: `${exam.name} updated` });
  })
);

/**
 * PATCH /api/exams/:examId/status
 * Transitions exam status: draft | open | published | locked.
 */
examsRouter.patch(
  "/:examId/status",
  ...adminGuard,
  asyncHandler(async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const orgId = getScopedOrganizationId(authReq, res);
    if (!orgId) return;

    const examId = String(req.params.examId);
    const status = (req.body as { status?: ExamStatus }).status;
    if (!Types.ObjectId.isValid(examId) || !status || !EXAM_STATUSES.includes(status)) {
      res.status(400).json({ success: false, message: "Valid exam id and status are required" });
      return;
    }

    const exam = await Exam.findOne({ _id: examId, organizationId: orgId });
    if (!exam) {
      res.status(404).json({ success: false, message: "Exam not found" });
      return;
    }

    exam.status = status;
    if (status === "published" && !exam.publishedAt) {
      exam.publishedAt = new Date();
    }
    exam.updatedBy = new Types.ObjectId(authReq.user!.userId);
    await exam.save();

    res.json({ success: true, data: exam, message: `${exam.name} marked as ${status}` });
  })
);

/**
 * DELETE /api/exams/:examId
 * Deletes an exam only if no marks have been entered for it.
 */
examsRouter.delete(
  "/:examId",
  ...adminGuard,
  asyncHandler(async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const orgId = getScopedOrganizationId(authReq, res);
    if (!orgId) return;

    const examId = String(req.params.examId);
    if (!Types.ObjectId.isValid(examId)) {
      res.status(400).json({ success: false, message: "Invalid exam id" });
      return;
    }

    const hasMarks = await StudentMark.exists({ organizationId: orgId, examId });
    if (hasMarks) {
      res.status(400).json({
        success: false,
        message: "Cannot delete an exam that already has marks entered"
      });
      return;
    }

    const deleted = await Exam.findOneAndDelete({ _id: examId, organizationId: orgId });
    if (!deleted) {
      res.status(404).json({ success: false, message: "Exam not found" });
      return;
    }

    res.json({ success: true, message: `${deleted.name} deleted` });
  })
);

export { examsRouter };
