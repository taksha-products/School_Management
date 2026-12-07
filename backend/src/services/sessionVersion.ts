import { Types } from "mongoose";

import { isRedisReady, redisClient } from "../config/redis";
import { RefreshToken } from "../models/RefreshToken";
import { User } from "../models/User";

/**
 * Makes changes to a user's access take effect on their very next request, instead of
 * when their 8-hour access token runs out.
 *
 * Each access token carries the user's `sessionVersion` at the time it was issued. Every
 * authenticated request compares it with the current value, read from Redis (or MongoDB
 * when Redis is down or the key is missing).
 */

export interface SessionState {
  version: number;
  active: boolean;
}

export type SessionCheck = "ok" | "stale" | "revoked";

/** How long a looked-up state may stay in Redis. Updates overwrite it immediately. */
const CACHE_TTL_SECONDS = 60 * 60;

const cacheKey = (userId: string): string => `taksha:user:session:${userId}`;

/**
 * Decides what to do with a token.
 * - "revoked": the user is gone or deactivated: sign them out.
 * - "stale": access changed since the token was issued: the client must refresh, which
 *   issues a token with the new permissions (or fails if the session was ended).
 */
export const checkSession = (tokenVersion: number | undefined, state: SessionState | null): SessionCheck => {
  if (!state || !state.active) {
    return "revoked";
  }
  return (tokenVersion ?? 0) === state.version ? "ok" : "stale";
};

const parseCached = (raw: string | null): SessionState | null => {
  if (!raw) {
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as Partial<SessionState>;
    if (typeof parsed.version === "number" && typeof parsed.active === "boolean") {
      return { version: parsed.version, active: parsed.active };
    }
  } catch {
    // fall through to the database
  }
  return null;
};

const loadFromDatabase = async (userId: string): Promise<SessionState | null> => {
  if (!Types.ObjectId.isValid(userId)) {
    return null;
  }
  const user = await User.findById(userId).select("sessionVersion isActive").lean();
  if (!user) {
    return null;
  }
  return { version: user.sessionVersion ?? 0, active: user.isActive !== false };
};

/** Current state for a user, or null if the user no longer exists. */
export const getSessionState = async (userId: string): Promise<SessionState | null> => {
  if (isRedisReady()) {
    try {
      const cached = parseCached(await redisClient.get(cacheKey(userId)));
      if (cached) {
        return cached;
      }
    } catch {
      // Redis hiccup: use the database.
    }
  }

  const state = await loadFromDatabase(userId);

  if (state && isRedisReady()) {
    try {
      // NX: never overwrite a value written by an update that happened while we were
      // reading the database, or a stale read could undo a revocation.
      await redisClient.set(cacheKey(userId), JSON.stringify(state), "EX", CACHE_TTL_SECONDS, "NX");
    } catch {
      // The database stays the source of truth.
    }
  }

  return state;
};

const publishState = async (userId: string, state: SessionState | null): Promise<void> => {
  if (!isRedisReady()) {
    return;
  }
  try {
    if (state) {
      await redisClient.set(cacheKey(userId), JSON.stringify(state), "EX", CACHE_TTL_SECONDS);
    } else {
      await redisClient.del(cacheKey(userId));
    }
  } catch (error) {
    // If this write fails, a cached older value could outlive the change; drop it instead.
    try {
      await redisClient.del(cacheKey(userId));
    } catch {
      const message = error instanceof Error ? error.message : String(error);
      // eslint-disable-next-line no-console
      console.error("Session cache update failed:", message);
    }
  }
};

/**
 * Raises the user's session version so every access token issued before now is rejected.
 * With `endSessions`, also revokes all refresh tokens, so the user must sign in again
 * (use for deactivation and password changes). Without it, clients silently refresh and
 * pick up the new permissions.
 */
export const bumpSessionVersion = async (
  userId: Types.ObjectId | string,
  options: { endSessions?: boolean } = {}
): Promise<SessionState | null> => {
  const id = String(userId);
  const updated = await User.findByIdAndUpdate(
    id,
    { $inc: { sessionVersion: 1 } },
    { new: true, projection: { sessionVersion: 1, isActive: 1 } }
  ).lean();

  if (options.endSessions) {
    await RefreshToken.updateMany(
      { userId: new Types.ObjectId(id), isRevoked: false },
      { $set: { isRevoked: true } }
    );
  }

  const state = updated
    ? { version: updated.sessionVersion ?? 0, active: updated.isActive !== false }
    : null;
  await publishState(id, state);
  return state;
};
