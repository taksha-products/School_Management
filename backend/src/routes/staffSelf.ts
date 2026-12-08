import { Router, type NextFunction, type Response } from "express";

import { STAFF_ROLE_TEMPLATES } from "../config/staffRoles";
import { auth, type AuthenticatedRequest } from "../middleware/auth";
import { Organization } from "../models/Organization";
import { StaffDocument } from "../models/StaffDocument";
import { StaffRecord } from "../models/StaffRecord";
import { User } from "../models/User";
import { toDetailsView, toDocumentView } from "../services/staffRecords";
import { asyncHandler } from "../utils/asyncHandler";
import { normalizeIndianMobile } from "../utils/phone";
import { toStaffView } from "./org/staff";
import { sendStaffDocument } from "./org/staffDetails";

/**
 * The signed-in staff member's own profile. Mounted at /api/staff/me.
 * Staff may change only their contact number; everything else is set by the admin. They
 * can read their HR details (sensitive numbers masked) and open their own documents.
 */
export const staffSelfRouter = Router();

const staffOnly = (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
  if (req.user?.role !== "staff") {
    res.status(403).json({ success: false, data: null, message: "Forbidden: staff access required" });
    return;
  }
  next();
};

const loadProfile = async (userId: string) => {
  const user = await User.findOne({ _id: userId, role: "staff", isActive: true });
  if (!user) {
    return null;
  }
  const scope = { organizationId: user.organizationId, userId: user._id };
  const [organization, record, documents] = await Promise.all([
    user.organizationId ? Organization.findById(user.organizationId).select("name") : null,
    StaffRecord.findOne(scope),
    StaffDocument.find(scope).sort({ createdAt: -1, _id: -1 })
  ]);
  const view = toStaffView(user);
  const roleLabel = STAFF_ROLE_TEMPLATES.find((t) => t.role === view.staffRole)?.label ?? "Staff";
  return {
    ...view,
    roleLabel,
    organizationName: organization?.name ?? null,
    details: toDetailsView(record),
    documents: documents.map(toDocumentView)
  };
};

staffSelfRouter.get(
  "/",
  auth,
  staffOnly,
  asyncHandler(async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const profile = await loadProfile(authReq.user!.userId);
    if (!profile) {
      res.status(404).json({ success: false, data: null, message: "Profile not found" });
      return;
    }
    res.json({ success: true, data: profile, message: "Profile fetched" });
  })
);

staffSelfRouter.put(
  "/",
  auth,
  staffOnly,
  asyncHandler(async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const { phone } = (req.body ?? {}) as { phone?: unknown };

    let normalized: string | undefined;
    if (phone !== undefined && phone !== null && phone !== "") {
      normalized = typeof phone === "string" ? normalizeIndianMobile(phone) ?? undefined : undefined;
      if (!normalized) {
        res.status(400).json({
          success: false,
          data: null,
          message: "Enter a valid 10-digit Indian mobile number"
        });
        return;
      }
    }

    const update = normalized
      ? { $set: { "staffProfile.phone": normalized } }
      : { $unset: { "staffProfile.phone": "" } };
    await User.updateOne({ _id: authReq.user!.userId, role: "staff", isActive: true }, update);

    const profile = await loadProfile(authReq.user!.userId);
    res.json({ success: true, data: profile, message: "Profile updated" });
  })
);

/** GET /api/staff/me/documents/:docId/file — opens or downloads one of the staff member's own documents. */
staffSelfRouter.get(
  "/documents/:docId/file",
  auth,
  staffOnly,
  asyncHandler(async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const user = await User.findOne({ _id: authReq.user!.userId, role: "staff", isActive: true }).select(
      "organizationId"
    );
    if (!user?.organizationId) {
      res.status(404).json({ success: false, data: null, message: "Document not found" });
      return;
    }
    await sendStaffDocument(authReq, res, { organizationId: user.organizationId, userId: user._id });
  })
);
