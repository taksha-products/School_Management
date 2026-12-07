import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";

import type { StaffPermissions, StaffRole, UserRole } from "../models/User";
import { checkSession, getSessionState, type SessionCheck } from "../services/sessionVersion";
import { verifyAccessToken } from "../utils/jwt";

export interface DecodedAuthUser {
  userId: string;
  role: UserRole;
  organizationId: string | null;
  name: string;
  phone?: string;
  staffPermissions?: StaffPermissions;
  staffRole?: StaffRole;
  parentStudentIds?: string[];
}

export interface AuthenticatedRequest extends Request {
  user?: DecodedAuthUser;
}

const extractBearerToken = (authorization: string | undefined): string | null => {
  if (!authorization?.startsWith("Bearer ")) {
    return null;
  }
  return authorization.slice("Bearer ".length);
};

const extractAccessToken = (req: Request): string | null => {
  const cookieToken = req.cookies?.access_token as string | undefined;
  if (cookieToken) {
    return cookieToken;
  }

  const isMobileClient = req.headers["x-api-client"] === "mobile";
  if (isMobileClient) {
    return extractBearerToken(req.headers.authorization);
  }

  return null;
};

/**
 * Authenticates requests via:
 * - Web: httpOnly `access_token` cookie
 * - Mobile: `Authorization: Bearer <accessToken>` **and** `x-api-client: mobile`
 *
 * After the signature check it confirms the token still matches the user's current
 * session version, so deactivation and permission changes apply on the next request:
 * - deactivated or deleted user: 401 `SESSION_REVOKED` (client signs out)
 * - access changed since issue: 401 `TOKEN_EXPIRED` (client refreshes and retries)
 */
export const auth = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  const token = extractAccessToken(req);

  if (!token) {
    res.status(401).json({
      success: false,
      data: null,
      message: "Unauthorized: token missing",
      code: "TOKEN_INVALID"
    });
    return;
  }

  let decoded: ReturnType<typeof verifyAccessToken>;
  try {
    decoded = verifyAccessToken(token);
  } catch (error) {
    if (error instanceof jwt.TokenExpiredError) {
      res.status(401).json({
        success: false,
        data: null,
        message: "Access token expired",
        code: "TOKEN_EXPIRED"
      });
      return;
    }

    res.status(401).json({
      success: false,
      data: null,
      message: "Unauthorized: invalid token",
      code: "TOKEN_INVALID"
    });
    return;
  }

  let check: SessionCheck;
  try {
    check = checkSession(decoded.sessionVersion, await getSessionState(decoded.userId));
  } catch (error) {
    next(error);
    return;
  }

  if (check === "revoked") {
    res.status(401).json({
      success: false,
      data: null,
      message: "Your session has ended. Please sign in again.",
      code: "SESSION_REVOKED"
    });
    return;
  }

  if (check === "stale") {
    // Same code as a normal expiry: clients already refresh on it, and the refresh
    // issues a token with the user's current permissions.
    res.status(401).json({
      success: false,
      data: null,
      message: "Access changed; refresh your session",
      code: "TOKEN_EXPIRED"
    });
    return;
  }

  req.user = {
    userId: decoded.userId,
    role: decoded.role as UserRole,
    organizationId: decoded.organizationId,
    name: decoded.name,
    phone: decoded.phone,
    staffPermissions: decoded.staffPermissions ?? decoded.permissions,
    staffRole: decoded.staffRole,
    parentStudentIds: decoded.parentStudentIds
  };
  next();
};
