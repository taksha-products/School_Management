import { Router, type NextFunction, type Response } from "express";

import { STAFF_ROLE_TEMPLATES } from "../config/staffRoles";
import { auth, type AuthenticatedRequest } from "../middleware/auth";
import { Organization } from "../models/Organization";
import { User } from "../models/User";
import { asyncHandler } from "../utils/asyncHandler";
import { normalizeIndianMobile } from "../utils/phone";
import { toStaffView } from "./org/staff";

/**
 * The signed-in staff member's own profile. Mounted at /api/staff/me.
 * Staff may change only their contact number; everything else is set by the admin.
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
  const organization = user.organizationId
    ? await Organization.findById(user.organizationId).select("name")
    : null;
  const view = toStaffView(user);
  const roleLabel = STAFF_ROLE_TEMPLATES.find((t) => t.role === view.staffRole)?.label ?? "Staff";
  return { ...view, roleLabel, organizationName: organization?.name ?? null };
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
