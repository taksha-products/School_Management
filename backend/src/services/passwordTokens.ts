import crypto from "crypto";
import { Types } from "mongoose";

import { PasswordToken, type PasswordTokenPurpose } from "../models/PasswordToken";
import { hashToken } from "../utils/tokenHash";

/** How long each kind of link stays valid. */
export const PASSWORD_TOKEN_TTL_MS: Record<PasswordTokenPurpose, number> = {
  invite: 72 * 60 * 60 * 1000,
  reset: 60 * 60 * 1000
};

const TOKEN_BYTES = 32;

export interface IssuedPasswordToken {
  token: string;
  expiresAt: Date;
}

/**
 * Issues a fresh one-time link for a user. Any earlier unused link of either kind for the
 * same user stops working, so only the newest link the admin shared is valid.
 */
export const issuePasswordToken = async (params: {
  userId: Types.ObjectId | string;
  organizationId: Types.ObjectId | string | null;
  purpose: PasswordTokenPurpose;
  createdBy?: Types.ObjectId | string | null;
  now?: Date;
}): Promise<IssuedPasswordToken> => {
  const now = params.now ?? new Date();
  const userId = new Types.ObjectId(String(params.userId));

  await PasswordToken.updateMany({ userId, usedAt: null }, { $set: { usedAt: now } });

  const token = crypto.randomBytes(TOKEN_BYTES).toString("base64url");
  const expiresAt = new Date(now.getTime() + PASSWORD_TOKEN_TTL_MS[params.purpose]);

  await PasswordToken.create({
    userId,
    organizationId: params.organizationId ? new Types.ObjectId(String(params.organizationId)) : null,
    purpose: params.purpose,
    tokenHash: hashToken(token),
    expiresAt,
    usedAt: null,
    createdBy: params.createdBy ? new Types.ObjectId(String(params.createdBy)) : null
  });

  return { token, expiresAt };
};

/** Rejects obviously malformed input before touching the database. */
export const looksLikePasswordToken = (raw: unknown): raw is string =>
  typeof raw === "string" && /^[A-Za-z0-9_-]{32,128}$/.test(raw);

/** Returns the link's record if it is still usable, without using it up. */
export const findUsablePasswordToken = async (raw: string, now: Date = new Date()) =>
  PasswordToken.findOne({ tokenHash: hashToken(raw), usedAt: null, expiresAt: { $gt: now } });

/**
 * Atomically marks a link as used and returns it, or null if it is unknown, expired or
 * already used. Two requests racing with the same link cannot both succeed.
 */
export const consumePasswordToken = async (raw: string, now: Date = new Date()) =>
  PasswordToken.findOneAndUpdate(
    { tokenHash: hashToken(raw), usedAt: null, expiresAt: { $gt: now } },
    { $set: { usedAt: now } },
    { new: true }
  );
