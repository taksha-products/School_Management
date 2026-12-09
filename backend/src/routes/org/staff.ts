import bcrypt from "bcryptjs";
import crypto from "crypto";
import { Router, type Response } from "express";
import { Types } from "mongoose";

import { disconnectUserSockets } from "../../config/socket";
import {
  resolveStaffPermissions,
  samePermissions,
  STAFF_ROLE_TEMPLATES
} from "../../config/staffRoles";
import { auth, type AuthenticatedRequest } from "../../middleware/auth";
import { orgScope } from "../../middleware/orgScope";
import { isOrgAdmin } from "../../middleware/roleCheck";
import { Organization } from "../../models/Organization";
import { STAFF_ROLES, User, type IUser, type StaffProfile, type StaffRole } from "../../models/User";
import type { PasswordTokenPurpose } from "../../models/PasswordToken";
import { issuePasswordToken } from "../../services/passwordTokens";
import { emailStaffLink } from "../../services/staffLinkEmail";
import { bumpSessionVersion } from "../../services/sessionVersion";
import { asyncHandler } from "../../utils/asyncHandler";
import { getScopedOrganizationId } from "../../utils/orgFilter";
import { schoolInitials } from "../../utils/orgCode";
import { normalizeIndianMobile } from "../../utils/phone";

/**
 * Staff accounts of one school, managed by its org admin. Mounted at /api/org/staff.
 * Every route acts only on users with role "staff" in the admin's own organization.
 */
export const orgStaffRouter = Router();

const guard = [auth, orgScope, isOrgAdmin] as const;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_TEXT = 100;
const PAGE_LIMIT_MAX = 100;

type StaffStatus = "active" | "inactive" | "invited";

/** Shape returned to the admin screens. Never includes the password hash or 2FA data. */
export const toStaffView = (user: IUser) => {
  const invitePending = Boolean(user.invitedAt) && !user.passwordSetAt;
  const status: StaffStatus = !user.isActive ? "inactive" : invitePending ? "invited" : "active";
  return {
    _id: user._id.toString(),
    name: user.name,
    email: user.email,
    staffRole: user.staffRole ?? "custom",
    staffPermissions: resolveStaffPermissions(user.staffRole ?? "custom", user.staffPermissions),
    staffProfile: {
      employeeId: user.staffProfile?.employeeId ?? null,
      designation: user.staffProfile?.designation ?? null,
      department: user.staffProfile?.department ?? null,
      joiningDate: user.staffProfile?.joiningDate ?? null,
      phone: user.staffProfile?.phone ?? null
    },
    isActive: user.isActive,
    status,
    invitePending,
    invitedAt: user.invitedAt ?? null,
    lastLoginAt: user.lastLoginAt ?? null,
    createdAt: (user as IUser & { createdAt?: Date }).createdAt ?? null
  };
};

const orgIdOf = (req: AuthenticatedRequest, res: Response): Types.ObjectId =>
  new Types.ObjectId(getScopedOrganizationId(req, res)!);

const badRequest = (res: Response, message: string, code?: string): void => {
  res.status(400).json({ success: false, data: null, message, ...(code ? { code } : {}) });
};

const notFound = (res: Response): void => {
  res.status(404).json({ success: false, data: null, message: "Staff member not found" });
};

const escapeRegex = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const cleanText = (value: unknown): string | undefined | null => {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
};

interface ParsedInput {
  name?: string;
  email?: string;
  staffRole?: StaffRole;
  profile?: StaffProfile;
  permissions?: unknown;
}

/**
 * Validates and normalises the editable fields. Unknown fields are ignored, so a request
 * can never set the password hash, role, organization or 2FA data.
 */
const parseStaffInput = (
  body: Record<string, unknown>,
  { requireAll }: { requireAll: boolean }
): { ok: true; value: ParsedInput } | { ok: false; message: string } => {
  const value: ParsedInput = {};

  if (body.name !== undefined || requireAll) {
    const name = cleanText(body.name);
    if (!name) return { ok: false, message: "Name is required" };
    if (name.length > MAX_TEXT) return { ok: false, message: "Name is too long" };
    value.name = name;
  }

  if (body.email !== undefined || requireAll) {
    const email = cleanText(body.email)?.toLowerCase();
    if (!email || !EMAIL_PATTERN.test(email) || email.length > 254) {
      return { ok: false, message: "Enter a valid email address" };
    }
    value.email = email;
  }

  if (body.staffRole !== undefined || requireAll) {
    const role = body.staffRole;
    if (typeof role !== "string" || !(STAFF_ROLES as readonly string[]).includes(role)) {
      return { ok: false, message: `Role must be one of: ${STAFF_ROLES.join(", ")}` };
    }
    value.staffRole = role as StaffRole;
  }

  if (body.staffProfile !== undefined) {
    if (!body.staffProfile || typeof body.staffProfile !== "object") {
      return { ok: false, message: "staffProfile must be an object" };
    }
    const p = body.staffProfile as Record<string, unknown>;
    const profile: StaffProfile = {};

    for (const key of ["employeeId", "designation", "department"] as const) {
      const text = cleanText(p[key]);
      if (text && text.length > MAX_TEXT) return { ok: false, message: `${key} is too long` };
      if (text) profile[key] = text;
    }

    const phoneText = cleanText(p.phone);
    if (phoneText) {
      const phone = normalizeIndianMobile(phoneText);
      if (!phone) return { ok: false, message: "Enter a valid 10-digit Indian mobile number" };
      profile.phone = phone;
    }

    const dateText = cleanText(p.joiningDate);
    if (dateText) {
      if (!/^\d{4}-\d{2}-\d{2}/.test(dateText)) {
        return { ok: false, message: "Joining date must be a date (YYYY-MM-DD)" };
      }
      const date = new Date(dateText);
      if (Number.isNaN(date.getTime())) return { ok: false, message: "Joining date is not valid" };
      profile.joiningDate = date;
    }

    value.profile = profile;
  }

  if (body.staffPermissions !== undefined) {
    if (!body.staffPermissions || typeof body.staffPermissions !== "object") {
      return { ok: false, message: "staffPermissions must be an object" };
    }
    value.permissions = body.staffPermissions;
  }

  return { ok: true, value };
};

const emailTaken = async (email: string, exceptId?: Types.ObjectId): Promise<boolean> =>
  Boolean(
    await User.exists({ email, ...(exceptId ? { _id: { $ne: exceptId } } : {}) })
  );

const employeeIdTaken = async (
  orgId: Types.ObjectId,
  employeeId: string,
  exceptId?: Types.ObjectId
): Promise<boolean> =>
  Boolean(
    await User.exists({
      organizationId: orgId,
      "staffProfile.employeeId": employeeId,
      ...(exceptId ? { _id: { $ne: exceptId } } : {})
    })
  );

/**
 * Generated employee IDs are the school's initials, EMP and a number, with no dashes:
 * GPSEMP0001 for Greenfield Public School, numbered per school. Counting also reads IDs
 * typed with dashes (GPS-EMP-0007, EMP-0007) and any initials, so renaming the school
 * never restarts the count.
 */
const GENERATED_ID_PATTERN = /^[A-Z0-9-]*EMP-?(\d+)$/i;

/**
 * The next free generated employee ID for a school: one past the highest EMP-number
 * already used (typed or generated), so IDs never repeat while those staff exist.
 */
export const nextEmployeeId = async (orgId: Types.ObjectId): Promise<string> => {
  const [org, rows] = await Promise.all([
    Organization.findById(orgId, { name: 1 }).lean(),
    User.find(
      { organizationId: orgId, "staffProfile.employeeId": GENERATED_ID_PATTERN },
      { "staffProfile.employeeId": 1 }
    ).lean()
  ]);
  let highest = 0;
  for (const row of rows) {
    const match = GENERATED_ID_PATTERN.exec(row.staffProfile?.employeeId ?? "");
    const value = match ? Number(match[1]) : 0;
    if (Number.isSafeInteger(value) && value > highest) highest = value;
  }
  return `${schoolInitials(org?.name ?? "")}EMP${String(highest + 1).padStart(4, "0")}`;
};

const isEmployeeIdClash = (error: unknown): boolean => {
  const e = error as { code?: number; keyPattern?: Record<string, unknown> };
  return e?.code === 11000 && Boolean(e.keyPattern?.["staffProfile.employeeId"]);
};

const findStaff = async (req: AuthenticatedRequest, res: Response): Promise<IUser | null> => {
  const id = req.params.id;
  if (typeof id !== "string" || !Types.ObjectId.isValid(id)) {
    return null;
  }
  return User.findOne({ _id: id, organizationId: orgIdOf(req, res), role: "staff" });
};

/** GET /api/org/staff/roles — the ready-made roles and their default permissions. */
orgStaffRouter.get(
  "/roles",
  ...guard,
  asyncHandler(async (_req, res) => {
    res.json({ success: true, data: STAFF_ROLE_TEMPLATES, message: "Staff roles" });
  })
);

/** GET /api/org/staff/next-employee-id — the ID a new staff member gets if none is typed. */
orgStaffRouter.get(
  "/next-employee-id",
  ...guard,
  asyncHandler(async (req, res) => {
    const employeeId = await nextEmployeeId(orgIdOf(req as AuthenticatedRequest, res));
    res.json({ success: true, data: { employeeId }, message: "Next employee ID" });
  })
);

/**
 * GET /api/org/staff?search=&role=&status=active|inactive|invited&page=&limit=
 * Lists the school's staff, newest first within name order.
 */
orgStaffRouter.get(
  "/",
  ...guard,
  asyncHandler(async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const query = req.query as Record<string, unknown>;
    const filter: Record<string, unknown> = { organizationId: orgIdOf(authReq, res), role: "staff" };

    const search = typeof query.search === "string" ? query.search.trim().slice(0, MAX_TEXT) : "";
    if (search) {
      const pattern = new RegExp(escapeRegex(search), "i");
      filter.$or = [
        { name: pattern },
        { email: pattern },
        { "staffProfile.employeeId": pattern },
        { "staffProfile.phone": pattern }
      ];
    }

    if (typeof query.role === "string" && (STAFF_ROLES as readonly string[]).includes(query.role)) {
      // Accounts created before roles existed have no staffRole and count as custom.
      filter.staffRole = query.role === "custom" ? { $in: ["custom", null] } : query.role;
    }

    if (query.status === "inactive") {
      filter.isActive = false;
    } else if (query.status === "invited") {
      filter.isActive = true;
      filter.invitedAt = { $ne: null };
      filter.passwordSetAt = null;
    } else if (query.status === "active") {
      filter.isActive = true;
      filter.$and = [{ $or: [{ invitedAt: null }, { passwordSetAt: { $ne: null } }] }];
    }

    const page = Math.max(1, Number.parseInt(String(query.page ?? "1"), 10) || 1);
    const limit = Math.min(
      PAGE_LIMIT_MAX,
      Math.max(1, Number.parseInt(String(query.limit ?? "20"), 10) || 20)
    );

    const [rows, total] = await Promise.all([
      User.find(filter)
        .sort({ name: 1, _id: 1 })
        .skip((page - 1) * limit)
        .limit(limit),
      User.countDocuments(filter)
    ]);

    res.json({
      success: true,
      data: rows.map(toStaffView),
      pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
      message: "Staff fetched"
    });
  })
);

/** What the admin learns about a link: where it was emailed, never the link itself. */
interface LinkEmailView {
  purpose: PasswordTokenPurpose;
  to: string;
  expiresAt: Date;
  sent: boolean;
  error: string | null;
}

/**
 * Issues a new one-time link for the staff member (cancelling any older one) and emails it
 * to them. A failed email leaves the account as it is; the admin can send again.
 */
const sendStaffLink = async (
  user: IUser,
  orgId: Types.ObjectId,
  purpose: PasswordTokenPurpose,
  createdBy: string | undefined
): Promise<LinkEmailView> => {
  const issued = await issuePasswordToken({ userId: user._id, organizationId: orgId, purpose, createdBy });
  const org = await Organization.findById(orgId).select("name").lean();
  const result = await emailStaffLink({
    to: { name: user.name, email: user.email! },
    schoolName: org?.name ?? "Your school",
    purpose,
    token: issued.token,
    expiresAt: issued.expiresAt
  });
  if (!result.success) {
    // eslint-disable-next-line no-console
    console.error(`[staff] ${purpose} email to user ${String(user._id)} failed: ${result.error}`);
  }
  return {
    purpose,
    to: user.email!,
    expiresAt: issued.expiresAt,
    sent: result.success,
    error: result.success ? null : "The email could not be sent. Try again in a few minutes."
  };
};

/**
 * POST /api/org/staff — creates a staff member without a password and emails them a
 * one-time invite link (72 hours). The admin never sees the link.
 */
orgStaffRouter.post(
  "/",
  ...guard,
  asyncHandler(async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const orgId = orgIdOf(authReq, res);
    const parsed = parseStaffInput((req.body ?? {}) as Record<string, unknown>, { requireAll: true });
    if (!parsed.ok) {
      badRequest(res, parsed.message, "VALIDATION");
      return;
    }
    const input = parsed.value;

    if (await emailTaken(input.email!)) {
      badRequest(res, "An account with this email already exists", "EMAIL_TAKEN");
      return;
    }
    if (input.profile?.employeeId && (await employeeIdTaken(orgId, input.profile.employeeId))) {
      badRequest(res, "This employee ID is already used in your school", "EMPLOYEE_ID_TAKEN");
      return;
    }

    // The account gets an unguessable password nobody knows; the invite link replaces it.
    const placeholderHash = await bcrypt.hash(crypto.randomBytes(32).toString("base64url"), 10);

    // Left blank, the employee ID is generated. Two admins adding staff at the same moment
    // can pick the same number; the unique index rejects one and it takes the next number.
    const typedEmployeeId = input.profile?.employeeId;
    let user: IUser | null = null;
    for (let attempt = 0; !user; attempt += 1) {
      const profile: StaffProfile = {
        ...(input.profile ?? {}),
        employeeId: typedEmployeeId ?? (await nextEmployeeId(orgId))
      };
      try {
        user = await User.create({
          name: input.name,
          email: input.email,
          passwordHash: placeholderHash,
          role: "staff",
          organizationId: orgId,
          staffRole: input.staffRole,
          staffPermissions: resolveStaffPermissions(input.staffRole!, input.permissions),
          staffProfile: profile,
          isActive: true,
          invitedAt: new Date()
        });
      } catch (error) {
        if (!isEmployeeIdClash(error)) throw error;
        if (typedEmployeeId || attempt >= 4) {
          badRequest(res, "This employee ID is already used in your school", "EMPLOYEE_ID_TAKEN");
          return;
        }
      }
    }

    const email = await sendStaffLink(user, orgId, "invite", authReq.user?.userId);

    res.status(201).json({
      success: true,
      data: { staff: toStaffView(user), email },
      message: email.sent
        ? `Staff member added. Invite emailed to ${email.to}.`
        : "Staff member added, but the invite email could not be sent. Use Resend invite."
    });
  })
);

/**
 * PUT /api/org/staff/:id — edits name, email, role, permissions or profile. A change to
 * role or permissions applies on the staff member's next request; an email change signs
 * them out everywhere.
 */
orgStaffRouter.put(
  "/:id",
  ...guard,
  asyncHandler(async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const orgId = orgIdOf(authReq, res);
    const user = await findStaff(authReq, res);
    if (!user) {
      notFound(res);
      return;
    }

    const parsed = parseStaffInput((req.body ?? {}) as Record<string, unknown>, { requireAll: false });
    if (!parsed.ok) {
      badRequest(res, parsed.message, "VALIDATION");
      return;
    }
    const input = parsed.value;

    if (input.email && input.email !== user.email && (await emailTaken(input.email, user._id))) {
      badRequest(res, "An account with this email already exists", "EMAIL_TAKEN");
      return;
    }
    if (
      input.profile?.employeeId &&
      (await employeeIdTaken(orgId, input.profile.employeeId, user._id))
    ) {
      badRequest(res, "This employee ID is already used in your school", "EMPLOYEE_ID_TAKEN");
      return;
    }

    const previousRole = user.staffRole ?? "custom";
    const previousPermissions = resolveStaffPermissions(previousRole, user.staffPermissions);
    const emailChanged = Boolean(input.email && input.email !== user.email);

    if (input.name) user.name = input.name;
    if (input.email) user.email = input.email;
    if (input.profile) user.staffProfile = input.profile;

    const nextRole = input.staffRole ?? previousRole;
    if (input.staffRole !== undefined || input.permissions !== undefined) {
      // A new role starts from its defaults; explicit permissions override them.
      const base = input.staffRole !== undefined && input.staffRole !== previousRole ? undefined : previousPermissions;
      user.staffRole = nextRole;
      user.staffPermissions = resolveStaffPermissions(nextRole, input.permissions ?? base);
    }

    await user.save();

    const accessChanged =
      nextRole !== previousRole || !samePermissions(previousPermissions, user.staffPermissions);
    if (emailChanged) {
      await bumpSessionVersion(user._id, { endSessions: true });
      disconnectUserSockets(user._id.toString());
    } else if (accessChanged) {
      await bumpSessionVersion(user._id);
    }

    const fresh = await User.findById(user._id);
    res.json({
      success: true,
      data: toStaffView(fresh ?? user),
      message: "Staff member updated"
    });
  })
);

/**
 * PUT /api/org/staff/:id/status { isActive } — deactivating signs the person out at once
 * and blocks sign-in; activating lets them sign in again.
 */
orgStaffRouter.put(
  "/:id/status",
  ...guard,
  asyncHandler(async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const { isActive } = (req.body ?? {}) as { isActive?: unknown };
    if (typeof isActive !== "boolean") {
      badRequest(res, "isActive (true or false) is required", "VALIDATION");
      return;
    }

    const user = await findStaff(authReq, res);
    if (!user) {
      notFound(res);
      return;
    }

    if (user.isActive !== isActive) {
      user.isActive = isActive;
      await user.save();
      await bumpSessionVersion(user._id, { endSessions: !isActive });
      if (!isActive) {
        disconnectUserSockets(user._id.toString());
      }
    }

    const fresh = await User.findById(user._id);
    res.json({
      success: true,
      data: toStaffView(fresh ?? user),
      message: isActive ? "Staff member activated" : "Staff member deactivated and signed out"
    });
  })
);

/**
 * POST /api/org/staff/:id/link { purpose: "invite" | "reset" } — emails a new one-time
 * link. Any earlier unused link for this person stops working.
 */
orgStaffRouter.post(
  "/:id/link",
  ...guard,
  asyncHandler(async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const { purpose } = (req.body ?? {}) as { purpose?: unknown };
    if (purpose !== "invite" && purpose !== "reset") {
      badRequest(res, "purpose must be invite or reset", "VALIDATION");
      return;
    }

    const user = await findStaff(authReq, res);
    if (!user) {
      notFound(res);
      return;
    }
    if (!user.isActive) {
      badRequest(res, "Activate this staff member before sending a link", "INACTIVE");
      return;
    }

    if (purpose === "invite" && !user.invitedAt) {
      user.invitedAt = new Date();
      await user.save();
    }

    const email = await sendStaffLink(user, orgIdOf(authReq, res), purpose, authReq.user?.userId);
    if (!email.sent) {
      res.status(502).json({ success: false, data: { email }, message: email.error, code: "EMAIL_FAILED" });
      return;
    }

    res.json({
      success: true,
      data: { staff: toStaffView(user), email },
      message:
        purpose === "invite" ? `Invite emailed to ${email.to}` : `Password reset link emailed to ${email.to}`
    });
  })
);
