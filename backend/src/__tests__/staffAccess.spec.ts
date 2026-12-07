import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { Types } from "mongoose";

import { resolveStaffPermissions, samePermissions, staffRoleTemplate } from "../config/staffRoles";
import type { IUser } from "../models/User";
import { looksLikePasswordToken } from "../services/passwordTokens";
import { checkSession } from "../services/sessionVersion";
import { generateAccessToken, verifyAccessToken } from "../utils/jwt";
import { schoolInitials } from "../utils/orgCode";
import { passwordProblem } from "../utils/passwordPolicy";

describe("staff role templates", () => {
  it("fills in each role's default permissions", () => {
    assert.deepEqual(resolveStaffPermissions("accountant", undefined), {
      canCollectFees: true,
      canManageStudents: false,
      canViewReports: true,
      canManageBuses: false
    });
    assert.equal(resolveStaffPermissions("transport", null).canManageBuses, true);
    assert.equal(Object.values(resolveStaffPermissions("teacher", {})).some(Boolean), false);
  });

  it("applies only boolean overrides for known permissions", () => {
    const result = resolveStaffPermissions("teacher", {
      canViewReports: true,
      canManageBuses: "yes",
      isSuperAdmin: true,
      passwordHash: "x"
    });
    assert.deepEqual(result, {
      canCollectFees: false,
      canManageStudents: false,
      canViewReports: true,
      canManageBuses: false
    });
    assert.equal("isSuperAdmin" in result, false);
  });

  it("treats an unknown role as custom", () => {
    assert.equal(staffRoleTemplate("nope" as never).role, "custom");
  });

  it("compares permission sets, treating missing as false", () => {
    assert.equal(
      samePermissions(undefined, resolveStaffPermissions("teacher", undefined)),
      true
    );
    assert.equal(
      samePermissions(resolveStaffPermissions("teacher", undefined), resolveStaffPermissions("office", undefined)),
      false
    );
  });
});

describe("password policy", () => {
  it("rejects short, letter-only, number-only and oversized passwords", () => {
    assert.match(passwordProblem("abc12") ?? "", /at least 8/);
    assert.match(passwordProblem("abcdefgh") ?? "", /letter and one number/);
    assert.match(passwordProblem("12345678") ?? "", /letter and one number/);
    assert.match(passwordProblem(`a1${"x".repeat(80)}`) ?? "", /at most/);
    assert.equal(passwordProblem(undefined), "Password is required");
  });

  it("accepts a letter-and-number password of 8+ characters", () => {
    assert.equal(passwordProblem("school2026"), null);
  });
});

describe("session check", () => {
  it("accepts a token whose version matches an active user", () => {
    assert.equal(checkSession(3, { version: 3, active: true }), "ok");
  });

  it("treats tokens issued before versions existed as version 0", () => {
    assert.equal(checkSession(undefined, { version: 0, active: true }), "ok");
    assert.equal(checkSession(undefined, { version: 1, active: true }), "stale");
  });

  it("asks for a refresh when access changed after the token was issued", () => {
    assert.equal(checkSession(2, { version: 3, active: true }), "stale");
  });

  it("signs out deactivated and deleted users", () => {
    assert.equal(checkSession(3, { version: 3, active: false }), "revoked");
    assert.equal(checkSession(0, null), "revoked");
  });
});

describe("access token session version", () => {
  it("round-trips the user's session version", () => {
    process.env.JWT_SECRET ??= "unit-test-secret";
    const user = {
      _id: new Types.ObjectId(),
      organizationId: new Types.ObjectId(),
      role: "staff",
      name: "T",
      sessionVersion: 7
    } as unknown as IUser;
    assert.equal(verifyAccessToken(generateAccessToken(user)).sessionVersion, 7);
  });
});

describe("password link format", () => {
  it("accepts base64url tokens and rejects anything else", () => {
    assert.equal(looksLikePasswordToken("a".repeat(43)), true);
    assert.equal(looksLikePasswordToken("short"), false);
    assert.equal(looksLikePasswordToken({ $ne: null }), false);
    assert.equal(looksLikePasswordToken(`${"a".repeat(40)}$`), false);
  });
});

describe("school initials for staff IDs", () => {
  it("uses the initials of a school's name, or the start of a one-word name", () => {
    assert.equal(schoolInitials("Greenfield Public School"), "GPS");
    assert.equal(schoolInitials("Riverside Academy"), "RA");
    assert.equal(schoolInitials("The School of St. Mary's"), "SSMS");
    assert.equal(schoolInitials("Delhi Public School, Bangalore East"), "DPSB");
    assert.equal(schoolInitials("Vidyaniketan"), "VID");
    assert.equal(schoolInitials("  "), "SCH");
  });
});
