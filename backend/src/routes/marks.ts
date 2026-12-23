import { Router } from "express";
import { Types } from "mongoose";

import { auth, type AuthenticatedRequest } from "../middleware/auth";
import { orgScope } from "../middleware/orgScope";
import { isOrgAdminOrStaff } from "../middleware/roleCheck";
import { Exam } from "../models/Exam";
import { Student } from "../models/Student";
import {
  MARK_ATTENDANCE_STATUSES,
  StudentMark,
  type MarkAttendanceStatus
} from "../models/StudentMark";
import {
  classLabel,
  classStudentFilter,
  loadSchoolContext,
  parseClassRef,
  schoolClasses
} from "../services/classAccess";
import {
  buildStudentMarksReport,
  checkMarksAccess,
  computeGradeLetter,
  getTeacherMarkSlots,
  resolveExamSubject
} from "../services/marksService";
import { asyncHandler } from "../utils/asyncHandler";
import { getScopedOrganizationId } from "../utils/orgFilter";

const marksRouter = Router();

const guard = [auth, orgScope, isOrgAdminOrStaff] as const;

const isAdminOrTeacher = (req: AuthenticatedRequest): boolean =>
  req.user?.role === "orgAdmin" ||
  req.user?.role === "superAdmin" ||
  (req.user?.role === "staff" && req.user?.staffRole === "teacher");

/**
 * GET /api/marks/my-classes?examId=
 * Returns exams for the academic year and the teacher's assigned (class, subject) slots
 * for the selected exam (e.g. a Social teacher sees all 5 classes they teach Social in).
 */
marksRouter.get(
  "/my-classes",
  ...guard,
  asyncHandler(async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    if (!isAdminOrTeacher(authReq)) {
      res.status(403).json({ success: false, message: "Teachers or admins only" });
      return;
    }

    const orgId = getScopedOrganizationId(authReq, res);
    if (!orgId) return;

    const ctx = await loadSchoolContext(orgId);
    if (!ctx) {
      res.status(404).json({ success: false, message: "School not found" });
      return;
    }

    const exams = await Exam.find({
      organizationId: ctx.orgId,
      academicYear: ctx.academicYear,
      status: { $in: ["open", "published", "locked"] }
    })
      .sort({ createdAt: -1 })
      .lean();

    const requestedExamId = typeof req.query.examId === "string" ? req.query.examId.trim() : "";
    const selectedExam =
      exams.find((e) => String(e._id) === requestedExamId) ??
      exams.find((e) => e.status === "open") ??
      exams[0] ??
      null;

    if (!selectedExam) {
      res.json({
        success: true,
        data: {
          academicYear: ctx.academicYear,
          exams: [],
          selectedExamId: null,
          slots: [],
          classTeacherClasses: []
        }
      });
      return;
    }

    const examDoc = await Exam.findById(selectedExam._id);
    const { slots, classTeacherClasses } = examDoc
      ? await getTeacherMarkSlots({
          ctx,
          teacherId: authReq.user!.userId,
          exam: examDoc
        })
      : { slots: [], classTeacherClasses: [] };

    res.json({
      success: true,
      data: {
        academicYear: ctx.academicYear,
        exams: exams.map((e) => ({
          _id: String(e._id),
          name: e.name,
          type: e.type,
          term: e.term,
          status: e.status,
          defaultMaxMarks: e.defaultMaxMarks,
          defaultPassMarks: e.defaultPassMarks
        })),
        selectedExamId: String(selectedExam._id),
        slots,
        classTeacherClasses
      }
    });
  })
);

/**
 * GET /api/marks/sheet?examId=&grade=&section=&subject=
 * Loads the marks entry sheet for one (exam, class, subject).
 */
marksRouter.get(
  "/sheet",
  ...guard,
  asyncHandler(async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    if (!isAdminOrTeacher(authReq)) {
      res.status(403).json({ success: false, message: "Teachers or admins only" });
      return;
    }

    const orgId = getScopedOrganizationId(authReq, res);
    if (!orgId) return;

    const ctx = await loadSchoolContext(orgId);
    if (!ctx) {
      res.status(404).json({ success: false, message: "School not found" });
      return;
    }

    const examId = String(req.query.examId ?? "").trim();
    const subjectParam = String(req.query.subject ?? "").trim();
    const ref = parseClassRef(ctx.gradeConfig, req.query.grade, req.query.section);

    if (!Types.ObjectId.isValid(examId) || !ref || !subjectParam) {
      res.status(400).json({ success: false, message: "examId, valid class, and subject are required" });
      return;
    }

    const exam = await Exam.findOne({ _id: examId, organizationId: ctx.orgId }).lean();
    if (!exam) {
      res.status(404).json({ success: false, message: "Exam not found" });
      return;
    }

    const access = await checkMarksAccess({
      ctx,
      userId: authReq.user!.userId,
      role: authReq.user!.role,
      ref,
      subject: subjectParam
    });
    if (!access.canEdit && !access.canViewSummary) {
      res.status(403).json({
        success: false,
        message: "You are not assigned to this class and subject"
      });
      return;
    }

    const subjectSpec = resolveExamSubject(exam, subjectParam);
    const students = await Student.find(classStudentFilter(ctx.orgId, ref))
      .select("_id name admissionNo")
      .sort({ name: 1 })
      .lean();

    const existing = await StudentMark.find({
      organizationId: ctx.orgId,
      examId: exam._id,
      grade: ref.grade,
      section: ref.section,
      subject: subjectSpec.name
    }).lean();

    const byStudent = new Map(existing.map((m) => [String(m.studentId), m]));
    const isAdmin = authReq.user!.role === "orgAdmin" || authReq.user!.role === "superAdmin";
    const canWrite = access.canEdit && (isAdmin ? exam.status !== "locked" : exam.status === "open");

    res.json({
      success: true,
      data: {
        exam: {
          _id: String(exam._id),
          name: exam.name,
          type: exam.type,
          status: exam.status,
          academicYear: exam.academicYear
        },
        class: {
          grade: ref.grade,
          section: ref.section,
          label: classLabel(ref)
        },
        subject: subjectSpec,
        canWrite,
        rows: students.map((s) => {
          const m = byStudent.get(String(s._id));
          return {
            studentId: String(s._id),
            name: s.name,
            admissionNo: s.admissionNo ?? "",
            marksObtained: m ? m.marksObtained : null,
            attendanceStatus: m ? m.attendanceStatus : ("present" as MarkAttendanceStatus),
            gradeLetter: m ? m.gradeLetter : "",
            remarks: m?.remarks ?? ""
          };
        })
      }
    });
  })
);

/**
 * PUT /api/marks/sheet
 * Bulk saves marks for one (exam, class, subject).
 */
marksRouter.put(
  "/sheet",
  ...guard,
  asyncHandler(async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    if (!isAdminOrTeacher(authReq)) {
      res.status(403).json({ success: false, message: "Teachers or admins only" });
      return;
    }

    const orgId = getScopedOrganizationId(authReq, res);
    if (!orgId) return;

    const ctx = await loadSchoolContext(orgId);
    if (!ctx) {
      res.status(404).json({ success: false, message: "School not found" });
      return;
    }

    const body = req.body as {
      examId?: string;
      grade?: string;
      section?: string;
      subject?: string;
      entries?: Array<{
        studentId?: string;
        marksObtained?: number | null;
        attendanceStatus?: MarkAttendanceStatus;
        remarks?: string;
      }>;
    };

    const examId = String(body.examId ?? "").trim();
    const subjectParam = String(body.subject ?? "").trim();
    const ref = parseClassRef(ctx.gradeConfig, body.grade, body.section);

    if (!Types.ObjectId.isValid(examId) || !ref || !subjectParam || !Array.isArray(body.entries)) {
      res.status(400).json({ success: false, message: "examId, valid class, subject, and entries are required" });
      return;
    }

    const exam = await Exam.findOne({ _id: examId, organizationId: ctx.orgId }).lean();
    if (!exam) {
      res.status(404).json({ success: false, message: "Exam not found" });
      return;
    }

    const isAdmin = authReq.user!.role === "orgAdmin" || authReq.user!.role === "superAdmin";
    if (!isAdmin && exam.status !== "open") {
      res.status(403).json({
        success: false,
        message: "This exam is not open for mark entry"
      });
      return;
    }
    if (exam.status === "locked") {
      res.status(403).json({ success: false, message: "This exam is locked" });
      return;
    }

    const access = await checkMarksAccess({
      ctx,
      userId: authReq.user!.userId,
      role: authReq.user!.role,
      ref,
      subject: subjectParam
    });
    if (!access.canEdit) {
      res.status(403).json({
        success: false,
        message: "You are not assigned to enter marks for this class and subject"
      });
      return;
    }

    const subjectSpec = resolveExamSubject(exam, subjectParam);
    const validStudents = await Student.find(classStudentFilter(ctx.orgId, ref))
      .select("_id")
      .lean();
    const validStudentIds = new Set(validStudents.map((s) => String(s._id)));

    const actorId = new Types.ObjectId(authReq.user!.userId);
    const ops = [];

    for (const entry of body.entries) {
      const sid = String(entry.studentId ?? "").trim();
      if (!validStudentIds.has(sid)) continue;

      const attendanceStatus: MarkAttendanceStatus = MARK_ATTENDANCE_STATUSES.includes(
        entry.attendanceStatus as MarkAttendanceStatus
      )
        ? (entry.attendanceStatus as MarkAttendanceStatus)
        : "present";

      let marksObtained: number | null = null;
      if (attendanceStatus === "present") {
        if (entry.marksObtained === null || entry.marksObtained === undefined || entry.marksObtained === ("" as unknown)) {
          // Skip blank rows so teachers can save partial sheets
          continue;
        }
        const n = Number(entry.marksObtained);
        if (!Number.isFinite(n) || n < 0 || n > subjectSpec.maxMarks) {
          res.status(400).json({
            success: false,
            message: `Marks must be between 0 and ${subjectSpec.maxMarks}`
          });
          return;
        }
        marksObtained = Math.round(n * 100) / 100;
      }

      const gradeLetter = computeGradeLetter(marksObtained, subjectSpec.maxMarks, attendanceStatus);
      const remarks = typeof entry.remarks === "string" ? entry.remarks.trim().slice(0, 200) : "";

      ops.push({
        updateOne: {
          filter: {
            organizationId: ctx.orgId,
            examId: exam._id,
            studentId: new Types.ObjectId(sid),
            subject: subjectSpec.name
          },
          update: {
            $set: {
              academicYear: exam.academicYear,
              grade: ref.grade,
              section: ref.section,
              marksObtained,
              maxMarks: subjectSpec.maxMarks,
              passMarks: subjectSpec.passMarks,
              attendanceStatus,
              gradeLetter,
              remarks: remarks || undefined,
              updatedBy: actorId
            },
            $setOnInsert: {
              enteredBy: actorId
            }
          },
          upsert: true
        }
      });
    }

    if (ops.length > 0) {
      await StudentMark.bulkWrite(ops);
    }

    res.json({
      success: true,
      data: { savedCount: ops.length },
      message: `Saved marks for ${ops.length} ${ops.length === 1 ? "student" : "students"}`
    });
  })
);

/**
 * GET /api/marks/class-summary?examId=&grade=&section=
 * Full subject matrix for a class (Admin or Class Teacher).
 */
marksRouter.get(
  "/class-summary",
  ...guard,
  asyncHandler(async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    if (!isAdminOrTeacher(authReq)) {
      res.status(403).json({ success: false, message: "Teachers or admins only" });
      return;
    }

    const orgId = getScopedOrganizationId(authReq, res);
    if (!orgId) return;

    const ctx = await loadSchoolContext(orgId);
    if (!ctx) {
      res.status(404).json({ success: false, message: "School not found" });
      return;
    }

    const examId = String(req.query.examId ?? "").trim();
    const ref = parseClassRef(ctx.gradeConfig, req.query.grade, req.query.section);
    if (!Types.ObjectId.isValid(examId) || !ref) {
      res.status(400).json({ success: false, message: "examId and valid class are required" });
      return;
    }

    const access = await checkMarksAccess({
      ctx,
      userId: authReq.user!.userId,
      role: authReq.user!.role,
      ref
    });
    if (!access.canViewSummary) {
      res.status(403).json({ success: false, message: "Class teacher or admin access required" });
      return;
    }

    const exam = await Exam.findOne({ _id: examId, organizationId: ctx.orgId }).lean();
    if (!exam) {
      res.status(404).json({ success: false, message: "Exam not found" });
      return;
    }

    const [students, marks] = await Promise.all([
      Student.find(classStudentFilter(ctx.orgId, ref))
        .select("_id name admissionNo")
        .sort({ name: 1 })
        .lean(),
      StudentMark.find({
        organizationId: ctx.orgId,
        examId: exam._id,
        grade: ref.grade,
        section: ref.section
      }).lean()
    ]);

    const subjectSet = new Set<string>((exam.subjects ?? []).map((s) => s.name.trim()));
    for (const m of marks) subjectSet.add(m.subject);
    const subjects = Array.from(subjectSet);

    const markMap = new Map(marks.map((m) => [`${String(m.studentId)}\u0000${m.subject}`, m]));

    const rows = students.map((s) => {
      let totalObtained = 0;
      let totalMax = 0;
      const bySubject: Record<
        string,
        { marksObtained: number | null; maxMarks: number; attendanceStatus: MarkAttendanceStatus; gradeLetter: string } | null
      > = {};

      for (const subj of subjects) {
        const m = markMap.get(`${String(s._id)}\u0000${subj}`);
        if (m) {
          bySubject[subj] = {
            marksObtained: m.marksObtained,
            maxMarks: m.maxMarks,
            attendanceStatus: m.attendanceStatus,
            gradeLetter: m.gradeLetter
          };
          if (m.attendanceStatus !== "exempt") {
            totalMax += m.maxMarks;
            if (m.attendanceStatus === "present" && m.marksObtained !== null) {
              totalObtained += m.marksObtained;
            }
          }
        } else {
          bySubject[subj] = null;
        }
      }

      const percentage = totalMax > 0 ? Math.round((totalObtained / totalMax) * 1000) / 10 : 0;
      return {
        studentId: String(s._id),
        name: s.name,
        admissionNo: s.admissionNo ?? "",
        bySubject,
        totalObtained,
        totalMax,
        percentage,
        overallGrade: totalMax > 0 ? computeGradeLetter(totalObtained, totalMax, "present") : ""
      };
    });

    res.json({
      success: true,
      data: {
        exam: {
          _id: String(exam._id),
          name: exam.name,
          type: exam.type,
          status: exam.status,
          academicYear: exam.academicYear
        },
        class: { grade: ref.grade, section: ref.section, label: classLabel(ref) },
        classes: schoolClasses(ctx.gradeConfig).map((c) => ({
          grade: c.grade,
          section: c.section,
          label: classLabel(c)
        })),
        subjects,
        rows
      }
    });
  })
);

/**
 * GET /api/marks/student/:studentId?academicYear=
 * Full report card across all exams for one student (Admin/Teacher).
 */
marksRouter.get(
  "/student/:studentId",
  ...guard,
  asyncHandler(async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    if (!isAdminOrTeacher(authReq)) {
      res.status(403).json({ success: false, message: "Teachers or admins only" });
      return;
    }

    const orgId = getScopedOrganizationId(authReq, res);
    if (!orgId) return;

    const studentId = String(req.params.studentId);
    if (!Types.ObjectId.isValid(studentId)) {
      res.status(400).json({ success: false, message: "Invalid student id" });
      return;
    }

    const ctx = await loadSchoolContext(orgId);
    if (!ctx) {
      res.status(404).json({ success: false, message: "School not found" });
      return;
    }

    const academicYear =
      typeof req.query.academicYear === "string" && req.query.academicYear.trim()
        ? req.query.academicYear.trim()
        : ctx.academicYear;

    const exams = await buildStudentMarksReport({
      organizationId: ctx.orgId,
      studentId,
      academicYear,
      publishedOnly: false
    });

    res.json({ success: true, data: { academicYear, exams } });
  })
);

export { marksRouter };
