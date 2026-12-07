import bcrypt from "bcryptjs";
import { Router } from "express";
import rateLimit from "express-rate-limit";

import { disconnectUserSockets } from "../config/socket";
import { auth, type AuthenticatedRequest } from "../middleware/auth";
import { Organization } from "../models/Organization";
import { User } from "../models/User";
import {
  consumePasswordToken,
  findUsablePasswordToken,
  looksLikePasswordToken
} from "../services/passwordTokens";
import { bumpSessionVersion } from "../services/sessionVersion";
import { asyncHandler } from "../utils/asyncHandler";
import { clearAuthCookies } from "../utils/authCookies";
import { isMobileApiClient } from "../utils/apiClient";
import { passwordProblem } from "../utils/passwordPolicy";
import { issueSession } from "./auth";

/**
 * Password endpoints for staff and org admins (parents sign in with OTP and have none).
 * Mounted at /api/auth/password.
 */
export const passwordRouter = Router();

const BCRYPT_ROUNDS = 10;

/** Roles that sign in with email and password and may set one through a link. */
const PASSWORD_ROLES = new Set(["staff", "orgAdmin"]);

const linkLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: "Too many attempts. Try again later." }
});

const changeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: "Too many attempts. Try again later." }
});

const INVALID_LINK = {
  success: false,
  data: null,
  message: "This link is invalid or has expired. Ask your school admin for a new one.",
  code: "LINK_INVALID"
} as const;

/**
 * POST /api/auth/password/link-info { token }
 * Tells the set-password page whose link it is, without using the link up.
 */
passwordRouter.post(
  "/link-info",
  linkLimiter,
  asyncHandler(async (req, res) => {
    const { token } = req.body as { token?: unknown };
    if (!looksLikePasswordToken(token)) {
      res.status(400).json(INVALID_LINK);
      return;
    }

    const record = await findUsablePasswordToken(token);
    const user = record ? await User.findById(record.userId).select("name email role isActive organizationId") : null;
    if (!record || !user || !user.isActive || !PASSWORD_ROLES.has(user.role)) {
      res.status(400).json(INVALID_LINK);
      return;
    }

    const organization = user.organizationId
      ? await Organization.findById(user.organizationId).select("name")
      : null;

    res.json({
      success: true,
      data: {
        name: user.name,
        email: user.email,
        purpose: record.purpose,
        organizationName: organization?.name ?? null,
        expiresAt: record.expiresAt
      },
      message: "Link is valid"
    });
  })
);

/**
 * POST /api/auth/password/set { token, password }
 * Sets a password from an invite or reset link. The link works once. Every existing
 * session of the user ends; they then sign in with the new password.
 */
passwordRouter.post(
  "/set",
  linkLimiter,
  asyncHandler(async (req, res) => {
    const { token, password } = req.body as { token?: unknown; password?: unknown };
    if (!looksLikePasswordToken(token)) {
      res.status(400).json(INVALID_LINK);
      return;
    }

    const problem = passwordProblem(password);
    if (problem) {
      res.status(400).json({ success: false, data: null, message: problem, code: "WEAK_PASSWORD" });
      return;
    }

    // Validate first so a weak password or inactive account does not burn the link.
    const pending = await findUsablePasswordToken(token);
    const pendingUser = pending ? await User.findById(pending.userId).select("role isActive") : null;
    if (!pending || !pendingUser || !pendingUser.isActive || !PASSWORD_ROLES.has(pendingUser.role)) {
      res.status(400).json(INVALID_LINK);
      return;
    }

    const record = await consumePasswordToken(token);
    if (!record) {
      res.status(400).json(INVALID_LINK);
      return;
    }

    const passwordHash = await bcrypt.hash(password as string, BCRYPT_ROUNDS);
    const user = await User.findOneAndUpdate(
      { _id: record.userId, isActive: true },
      { $set: { passwordHash, passwordSetAt: new Date() } },
      { new: true }
    );
    if (!user) {
      res.status(400).json(INVALID_LINK);
      return;
    }

    await bumpSessionVersion(user._id, { endSessions: true });
    disconnectUserSockets(user._id.toString());

    res.json({
      success: true,
      data: { email: user.email },
      message: "Password set. You can now sign in."
    });
  })
);

/**
 * POST /api/auth/password/change { currentPassword, newPassword }
 * For a signed-in staff member or org admin. Signs out every other device and keeps
 * this one signed in with a fresh session.
 */
passwordRouter.post(
  "/change",
  changeLimiter,
  auth,
  asyncHandler(async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const { currentPassword, newPassword } = req.body as {
      currentPassword?: unknown;
      newPassword?: unknown;
    };

    if (!authReq.user || !PASSWORD_ROLES.has(authReq.user.role)) {
      res.status(403).json({ success: false, data: null, message: "Password change is not available for this account" });
      return;
    }

    if (typeof currentPassword !== "string" || currentPassword.length === 0) {
      res.status(400).json({ success: false, data: null, message: "Current password is required" });
      return;
    }

    const problem = passwordProblem(newPassword);
    if (problem) {
      res.status(400).json({ success: false, data: null, message: problem, code: "WEAK_PASSWORD" });
      return;
    }

    if (newPassword === currentPassword) {
      res.status(400).json({
        success: false,
        data: null,
        message: "New password must be different from the current one"
      });
      return;
    }

    const user = await User.findById(authReq.user.userId);
    if (!user || !user.isActive) {
      res.status(401).json({ success: false, data: null, message: "Unauthorized", code: "SESSION_REVOKED" });
      return;
    }

    if (!(await bcrypt.compare(currentPassword, user.passwordHash))) {
      res.status(400).json({
        success: false,
        data: null,
        message: "Current password is incorrect",
        code: "WRONG_PASSWORD"
      });
      return;
    }

    user.passwordHash = await bcrypt.hash(newPassword as string, BCRYPT_ROUNDS);
    user.passwordSetAt = new Date();
    await user.save();

    const state = await bumpSessionVersion(user._id, { endSessions: true });
    disconnectUserSockets(user._id.toString());
    if (state) {
      user.sessionVersion = state.version;
    }

    try {
      const session = await issueSession(user, authReq, res);
      res.json({
        success: true,
        user: session.user,
        ...(session.accessToken && session.refreshToken
          ? { accessToken: session.accessToken, refreshToken: session.refreshToken, tokenType: "Bearer" }
          : {}),
        message: "Password changed. Other devices have been signed out."
      });
    } catch {
      // Password is changed; if a new session cannot be issued, sign this device out too.
      if (!isMobileApiClient(authReq)) {
        clearAuthCookies(res);
      }
      res.json({ success: true, user: null, message: "Password changed. Please sign in again." });
    }
  })
);
