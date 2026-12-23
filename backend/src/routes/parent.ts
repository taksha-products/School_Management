import { Router } from "express";
import { Types } from "mongoose";

import { auth, type AuthenticatedRequest } from "../middleware/auth";
import { orgScope } from "../middleware/orgScope";
import { requireOrgScope } from "../middleware/requireOrgScope";
import { isOrgFeatureEnabled, requireFeature } from "../middleware/featureFlag";
import { canAccessOrg, isParent } from "../middleware/roleCheck";
import { Bus } from "../models/Bus";
import { FeePayment } from "../models/FeePayment";
import { COMPLETED_PAYMENT_FILTER, SchoolFeePayment } from "../models/SchoolFeePayment";
import { Student } from "../models/Student";
import { StudentTransport } from "../models/StudentTransport";
import {
  getBusLiveStates,
  getParentBusTrail,
  getParentBusView,
  resolveOwnedChild
} from "../services/parentBusService";
import { childAttendanceMonth, childrenAttendanceOn } from "../services/parentAttendance";
import {
  getParentSupportInfo,
  listParentNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  updateParentProfile
} from "../services/parentInboxService";
import {
  createSchoolPaymentIntent,
  type SchoolPaymentLineBody
} from "../services/schoolFeeCollection";
import {
  buildReceiptView,
  buildStudentFeeLedgerView
} from "../services/schoolFeeService";
import { buildStudentMarksReport } from "../services/marksService";
import { loadSchoolContext } from "../services/classAccess";
import { asyncHandler } from "../utils/asyncHandler";
import { getScopedOrganizationId, orgFilter } from "../utils/orgFilter";
import { monthRange, schoolToday } from "../utils/schoolDate";
import { resolveEveningDrop, resolveSchoolLabel } from "../utils/transportStops";

// Ensure Bus is registered for transport.busId populate.
void Bus;

const parentRouter = Router();

const guard = [auth, orgScope, requireOrgScope, canAccessOrg, isParent] as const;

const assertParentChild = (req: AuthenticatedRequest, studentId: string): boolean => {
  return !!req.user?.parentStudentIds?.includes(studentId);
};

parentRouter.get(
  "/children",
  ...guard,
  asyncHandler(async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const childIds = authReq.user?.parentStudentIds ?? [];

    const children = await Student.find({
      ...orgFilter(authReq, res),
      _id: { $in: childIds }
    }).select("name grade status academicYear parentName parentPhone");

    const transports = await StudentTransport.find({
      ...orgFilter(authReq, res),
      studentId: { $in: childIds },
      status: "active"
    }).populate("busId", "busNumber routeName routeSource");

    const transportByStudent = new Map(
      transports.map((t) => [String(t.studentId), t])
    );

    const orgId = getScopedOrganizationId(authReq, res)!;
    const [gpsEnabled, portalEnabled] = await Promise.all([
      isOrgFeatureEnabled(orgId, "gpsTracking"),
      isOrgFeatureEnabled(orgId, "parentPortal")
    ]);
    const trackingEnabled = gpsEnabled === true && portalEnabled === true;

    // Coarse live state per bus (no location) for the dashboard chips; skipped when tracking is off.
    const busIdOf = (t: (typeof transports)[number]): string => {
      const populated = t.busId as unknown as { _id?: { toString(): string } } | null;
      return String(populated?._id ?? t.busId);
    };
    const liveStates = trackingEnabled
      ? await getBusLiveStates(orgId, transports.map(busIdOf))
      : new Map<string, string>();

    const today = schoolToday();
    const attendance = await childrenAttendanceOn({ organizationId: orgId, studentIds: childIds, date: today });

    const data = children.map((child) => {
      const transport = transportByStudent.get(String(child._id));
      const todays = attendance.get(String(child._id));
      const bus = transport?.busId as {
        busNumber?: string;
        routeName?: string;
        routeSource?: string;
      } | null;
      return {
        ...child.toObject(),
        /** Today's attendance at a glance; status is null until the class is marked. */
        attendanceToday: { date: today, status: todays?.status ?? null, sessions: todays?.sessions ?? {} },
        transport: transport
          ? {
              busNumber: bus?.busNumber,
              routeName: bus?.routeName,
              monthlyTransportFee: transport.monthlyTransportFee,
              schoolLabel: resolveSchoolLabel(bus?.routeSource),
              pickupStop: transport.pickupStop,
              dropStop: resolveEveningDrop(
                transport.pickupStop,
                transport.dropStop,
                bus?.routeSource
              ),
              trackingEnabled,
              liveState: trackingEnabled ? (liveStates.get(busIdOf(transport)) ?? null) : null
            }
          : null
      };
    });

    res.json({
      success: true,
      data,
      message: "Children fetched successfully"
    });
  })
);

/** GET /api/parent/children/:studentId/attendance?month=YYYY-MM (default: this month) */
parentRouter.get(
  "/children/:studentId/attendance",
  ...guard,
  asyncHandler(async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const studentId = String(req.params.studentId);
    if (!Types.ObjectId.isValid(studentId) || !assertParentChild(authReq, studentId)) {
      res.status(403).json({ success: false, data: null, message: "Forbidden: not your child" });
      return;
    }
    const month = typeof req.query.month === "string" ? req.query.month : schoolToday().slice(0, 7);
    const range = monthRange(month);
    if (!range) {
      res.status(400).json({ success: false, data: null, message: "Choose a valid month" });
      return;
    }
    const data = await childAttendanceMonth({
      organizationId: getScopedOrganizationId(authReq, res)!,
      studentId,
      ...range
    });
    if (!data) {
      res.status(404).json({ success: false, data: null, message: "Organization not found" });
      return;
    }
    res.json({ success: true, data: { month, today: schoolToday(), ...data }, message: "Attendance fetched" });
  })
);

parentRouter.get(
  "/children/:studentId/fees",
  ...guard,
  asyncHandler(async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const studentId = String(req.params.studentId);
    const { academicYear } = req.query as { academicYear?: string };

    if (!assertParentChild(authReq, studentId)) {
      res.status(403).json({
        success: false,
        data: null,
        message: "Forbidden: not your child"
      });
      return;
    }

    const year =
      academicYear ||
      (await Student.findById(studentId).then((s) => s?.academicYear));

    if (!year) {
      res.status(400).json({
        success: false,
        data: null,
        message: "academicYear is required"
      });
      return;
    }

    const data = await buildStudentFeeLedgerView(
      getScopedOrganizationId(authReq, res)!,
      studentId,
      year
    );

    if (!data) {
      res.status(404).json({ success: false, data: null, message: "Student not found" });
      return;
    }

    res.json({
      success: true,
      data,
      message: "Child fee ledger fetched successfully"
    });
  })
);

parentRouter.post(
  "/children/:studentId/payment-intent",
  ...guard,
  asyncHandler(async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const studentId = String(req.params.studentId);
    const { academicYear, payments, notes } = req.body as {
      academicYear?: string;
      payments?: SchoolPaymentLineBody[];
      notes?: string;
    };

    if (!assertParentChild(authReq, studentId)) {
      res.status(403).json({
        success: false,
        data: null,
        message: "Forbidden: not your child"
      });
      return;
    }

    if (!academicYear || !Array.isArray(payments) || payments.length === 0) {
      res.status(400).json({
        success: false,
        data: null,
        message: "academicYear and payments[] are required"
      });
      return;
    }

    const orgId = getScopedOrganizationId(authReq, res)!;

    try {
      const intent = await createSchoolPaymentIntent({
        organizationId: orgId,
        studentId,
        academicYear,
        payments,
        createdBy: authReq.user!.userId,
        notes
      });

      res.status(201).json({
        success: true,
        data: intent,
        message: "Payment intent created"
      });
    } catch (error) {
      res.status(400).json({
        success: false,
        data: null,
        message: error instanceof Error ? error.message : "Invalid payment request"
      });
    }
  })
);

parentRouter.get(
  "/children/:studentId/payments",
  ...guard,
  asyncHandler(async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const studentId = String(req.params.studentId);
    const { academicYear } = req.query as { academicYear?: string };

    if (!assertParentChild(authReq, studentId)) {
      res.status(403).json({
        success: false,
        data: null,
        message: "Forbidden: not your child"
      });
      return;
    }

    const filter: Record<string, unknown> = {
      ...orgFilter(authReq, res),
      studentId,
      ...COMPLETED_PAYMENT_FILTER
    };
    if (academicYear) {
      filter.academicYear = academicYear;
    }

    const payments = await SchoolFeePayment.find(filter)
      .select(
        "receiptNumber paymentDate paymentMode totalAmountPaid totalAmountDue feeHeadPayments notes"
      )
      .sort({ paymentDate: -1 });

    res.json({
      success: true,
      data: payments,
      message: "Payment history fetched successfully"
    });
  })
);

parentRouter.get(
  "/receipt/:receiptNumber",
  ...guard,
  asyncHandler(async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const orgId = getScopedOrganizationId(authReq, res)!;
    const receiptNumber = String(req.params.receiptNumber);

    const payment = await SchoolFeePayment.findOne({
      organizationId: orgId,
      receiptNumber,
      ...COMPLETED_PAYMENT_FILTER
    });

    if (!payment) {
      res.status(404).json({ success: false, data: null, message: "Receipt not found" });
      return;
    }

    if (!assertParentChild(authReq, payment.studentId.toString())) {
      res.status(403).json({
        success: false,
        data: null,
        message: "Forbidden: receipt does not belong to your child"
      });
      return;
    }

    const data = await buildReceiptView(orgId, receiptNumber);
    res.json({ success: true, data, message: "Receipt fetched successfully" });
  })
);

const busGuard = [
  ...guard,
  requireFeature("gpsTracking"),
  requireFeature("parentPortal")
] as const;

/**
 * Resolves the child for a bus request. The parent-child link and the child's active status
 * are checked against the database (not only the token), because assignments change while a
 * token is still valid. Callers answer 404 for any child that is not the caller's, so the API
 * never confirms whether another family's child exists.
 */
const resolveOwnChild = (
  req: AuthenticatedRequest,
  organizationId: string,
  studentId: string
): Promise<{ id: string; name: string } | null> =>
  resolveOwnedChild({ organizationId, parentUserId: req.user!.userId, studentId });

parentRouter.get(
  "/children/:studentId/bus",
  ...busGuard,
  asyncHandler(async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const organizationId = getScopedOrganizationId(authReq, res)!;
    const child = await resolveOwnChild(authReq, organizationId, String(req.params.studentId));

    if (!child) {
      res.status(404).json({ success: false, data: null, message: "Child not found" });
      return;
    }

    const data = await getParentBusView({
      organizationId,
      studentId: child.id,
      studentName: child.name
    });

    res.json({ success: true, data, message: "Bus status fetched successfully" });
  })
);

parentRouter.get(
  "/children/:studentId/bus/trail",
  ...busGuard,
  asyncHandler(async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const organizationId = getScopedOrganizationId(authReq, res)!;
    const child = await resolveOwnChild(authReq, organizationId, String(req.params.studentId));

    if (!child) {
      res.status(404).json({ success: false, data: null, message: "Child not found" });
      return;
    }

    const view = await getParentBusView({
      organizationId,
      studentId: child.id,
      studentName: child.name
    });

    const points =
      view.state === "running" && view.bus
        ? await getParentBusTrail({ organizationId, busId: view.bus.busId })
        : [];

    res.json({ success: true, data: { points }, message: "Bus trail fetched successfully" });
  })
);

parentRouter.get(
  "/notifications",
  ...guard,
  asyncHandler(async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const organizationId = getScopedOrganizationId(authReq, res)!;
    const userId = authReq.user!.userId;
    const data = await listParentNotifications({
      organizationId,
      userId,
      parentStudentIds: authReq.user?.parentStudentIds ?? []
    });
    res.json({ success: true, data, message: "Notifications fetched successfully" });
  })
);

parentRouter.post(
  "/notifications/read-all",
  ...guard,
  asyncHandler(async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const organizationId = getScopedOrganizationId(authReq, res)!;
    const count = await markAllNotificationsRead({
      organizationId,
      userId: authReq.user!.userId,
      parentStudentIds: authReq.user?.parentStudentIds ?? []
    });
    res.json({
      success: true,
      data: { marked: count },
      message: "All notifications marked as read"
    });
  })
);

parentRouter.post(
  "/notifications/:id/read",
  ...guard,
  asyncHandler(async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const organizationId = getScopedOrganizationId(authReq, res)!;
    const ok = await markNotificationRead({
      organizationId,
      userId: authReq.user!.userId,
      notificationId: String(req.params.id),
      parentStudentIds: authReq.user?.parentStudentIds ?? []
    });
    if (!ok) {
      res.status(404).json({ success: false, data: null, message: "Notification not found" });
      return;
    }
    res.json({ success: true, data: { read: true }, message: "Notification marked as read" });
  })
);

parentRouter.get(
  "/support",
  ...guard,
  asyncHandler(async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const organizationId = getScopedOrganizationId(authReq, res)!;
    const data = await getParentSupportInfo(organizationId);
    if (!data) {
      res.status(404).json({ success: false, data: null, message: "Organization not found" });
      return;
    }
    res.json({ success: true, data, message: "Support info fetched successfully" });
  })
);

parentRouter.get(
  "/profile",
  ...guard,
  asyncHandler(async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const data = await updateParentProfile({ userId: authReq.user!.userId });
    if (!data) {
      res.status(404).json({ success: false, data: null, message: "User not found" });
      return;
    }
    res.json({
      success: true,
      data: { ...data, organizationId: authReq.user!.organizationId },
      message: "Profile fetched successfully"
    });
  })
);

parentRouter.patch(
  "/profile",
  ...guard,
  asyncHandler(async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const name = typeof req.body?.name === "string" ? req.body.name : undefined;
    try {
      const data = await updateParentProfile({ userId: authReq.user!.userId, name });
      if (!data) {
        res.status(404).json({ success: false, data: null, message: "User not found" });
        return;
      }
      res.json({ success: true, data, message: "Profile updated successfully" });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to update profile";
      res.status(400).json({ success: false, data: null, message });
    }
  })
);

parentRouter.get(
  "/children/:studentId/transport-fees",
  ...guard,
  asyncHandler(async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const studentId = String(req.params.studentId);
    if (!assertParentChild(authReq, studentId)) {
      res.status(403).json({ success: false, message: "Access denied" });
      return;
    }

    const orgId = getScopedOrganizationId(authReq, res)!;
    const academicYear =
      typeof req.query.academicYear === "string" && req.query.academicYear.trim()
        ? req.query.academicYear.trim()
        : undefined;

    const filter: Record<string, unknown> = {
      organizationId: orgId,
      studentId,
      status: { $in: ["pending", "partial", "overdue"] }
    };
    if (academicYear) {
      filter.academicYear = academicYear;
    }

    const [dues, transport] = await Promise.all([
      FeePayment.find(filter).sort({ month: 1 }).lean(),
      StudentTransport.findOne({
        organizationId: orgId,
        studentId,
        isActive: true
      })
        .populate("busId", "busNumber routeName")
        .lean()
    ]);

    const bus = transport?.busId as { busNumber?: string; routeName?: string } | null;

    res.json({
      success: true,
      data: {
        busNumber: bus?.busNumber,
        routeName: bus?.routeName,
        monthlyTransportFee: transport?.monthlyTransportFee ?? null,
        dues: dues
          .map((d) => ({
            _id: String(d._id),
            month: d.month,
            academicYear: d.academicYear,
            amount: d.amount,
            amountPaid: d.amountPaid,
            balance: Math.max(0, d.amount - d.amountPaid),
            status: d.status
          }))
          .filter((d) => d.balance > 0)
      }
    });
  })
);

parentRouter.get(
  "/children/:studentId/marks",
  ...guard,
  asyncHandler(async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const studentId = String(req.params.studentId);
    if (!assertParentChild(authReq, studentId)) {
      res.status(403).json({ success: false, message: "Access denied" });
      return;
    }

    const orgId = getScopedOrganizationId(authReq, res)!;
    const ctx = await loadSchoolContext(orgId);
    const academicYear =
      typeof req.query.academicYear === "string" && req.query.academicYear.trim()
        ? req.query.academicYear.trim()
        : ctx?.academicYear ?? `${new Date().getFullYear()}-${String((new Date().getFullYear() + 1) % 100).padStart(2, "0")}`;

    const exams = await buildStudentMarksReport({
      organizationId: orgId,
      studentId,
      academicYear,
      publishedOnly: true
    });

    res.json({
      success: true,
      data: { academicYear, exams }
    });
  })
);

export default parentRouter;
