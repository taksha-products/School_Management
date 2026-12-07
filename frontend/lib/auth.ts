export type UserRole = "superAdmin" | "orgAdmin" | "staff" | "parent";

export interface StaffPermissions {
  canCollectFees: boolean;
  canManageStudents: boolean;
  canViewReports: boolean;
  canManageBuses: boolean;
}

export type StaffRole = "teacher" | "accountant" | "office" | "transport" | "custom";

export interface AuthUser {
  userId: string;
  name: string;
  email?: string;
  phone?: string;
  role: UserRole;
  organizationId: string | null;
  staffPermissions?: StaffPermissions;
  staffRole?: StaffRole;
  parentStudentIds?: string[];
}

export interface ApiUserPayload {
  id: string;
  name: string;
  email?: string;
  phone?: string;
  role: UserRole;
  organizationId: string | null;
  permissions?: StaffPermissions;
  staffRole?: StaffRole;
  parentStudentIds?: string[];
}

interface MeResponse {
  data?: AuthUser;
  user?: ApiUserPayload;
}

let currentUser: AuthUser | null = null;
const userListeners = new Set<(user: AuthUser | null) => void>();

/**
 * Runs `listener` whenever the signed-in user changes (sign-in, sign-out, or a session
 * refresh that brought new permissions). Returns the unsubscribe function.
 */
export const subscribeUser = (listener: (user: AuthUser | null) => void): (() => void) => {
  userListeners.add(listener);
  return () => {
    userListeners.delete(listener);
  };
};

const notifyUserListeners = (): void => {
  userListeners.forEach((listener) => listener(currentUser));
};

/**
 * Returns the in-memory authenticated user (never reads tokens from storage).
 */
export const getUser = (): AuthUser | null => currentUser;

/**
 * Stores the authenticated user in memory after login or session refresh.
 */
export const setUser = (user: AuthUser | null): void => {
  currentUser = user;
  notifyUserListeners();
};

/**
 * Clears the in-memory user without calling the logout API.
 */
export const clearUser = (): void => {
  currentUser = null;
  notifyUserListeners();
};

const mapApiUser = (user: ApiUserPayload): AuthUser => ({
  userId: user.id,
  name: user.name,
  email: user.email,
  phone: user.phone,
  role: user.role,
  organizationId: user.organizationId,
  staffPermissions: user.permissions,
  staffRole: user.staffRole,
  parentStudentIds: user.parentStudentIds
});

const mapMeData = (data: AuthUser): AuthUser => ({
  userId: data.userId,
  name: data.name,
  email: data.email,
  phone: data.phone,
  role: data.role,
  organizationId: data.organizationId ?? null,
  staffPermissions: data.staffPermissions,
  staffRole: data.staffRole,
  parentStudentIds: data.parentStudentIds
});

/**
 * Hydrates the session from the server using httpOnly cookies.
 * Call on app load and in protected layouts after a page refresh.
 */
export const bootstrapSession = async (): Promise<AuthUser | null> => {
  if (currentUser) {
    return currentUser;
  }

  const { api } = await import("./api");

  try {
    const response = await api.get<MeResponse>("/api/auth/me");
    const payload = response.data;

    if (payload.user) {
      const user = mapApiUser(payload.user);
      setUser(user);
      return user;
    }

    if (payload.data) {
      const user = mapMeData(payload.data);
      setUser(user);
      return user;
    }

    return null;
  } catch {
    clearUser();
    return null;
  }
};

const sameAccess = (a: AuthUser | null, b: AuthUser | null): boolean =>
  JSON.stringify([a?.userId, a?.role, a?.staffRole ?? null, a?.staffPermissions ?? null]) ===
  JSON.stringify([b?.userId, b?.role, b?.staffRole ?? null, b?.staffPermissions ?? null]);

/**
 * Re-reads the user from the server and updates the in-memory copy when access changed.
 * The route guard can renew a session on the server while navigating, so the browser
 * would otherwise keep showing permissions from before an admin's change.
 */
export const syncSessionUser = async (): Promise<void> => {
  if (!currentUser) {
    return;
  }
  const { api } = await import("./api");
  try {
    const payload = (await api.get<MeResponse>("/api/auth/me")).data;
    const fresh = payload.user ? mapApiUser(payload.user) : payload.data ? mapMeData(payload.data) : null;
    if (fresh && !sameAccess(currentUser, fresh)) {
      setUser({ ...fresh, email: fresh.email ?? currentUser?.email, staffRole: fresh.staffRole ?? currentUser?.staffRole });
    }
  } catch {
    // The API client already handles expired or ended sessions.
  }
};

/**
 * Applies login response user payload to in-memory session state.
 */
export const applyLoginUser = (user: ApiUserPayload): AuthUser => {
  const mapped = mapApiUser(user);
  setUser(mapped);
  return mapped;
};

/**
 * Revokes the server session and redirects to the login page.
 */
export const getLoginPathForRole = (role?: UserRole | null): string =>
  role === "parent" ? "/parent/login" : "/login";

export const logout = async (): Promise<void> => {
  const { api } = await import("./api");
  const role = currentUser?.role;

  try {
    await api.post("/api/auth/logout");
  } catch {
    // Still clear local state if the network call fails.
  } finally {
    clearUser();
    if (typeof window !== "undefined") {
      window.location.href = getLoginPathForRole(role);
    }
  }
};

/**
 * Returns the dashboard path for a given role.
 */
export const getRoleDashboardPath = (role: UserRole): string => {
  switch (role) {
    case "superAdmin":
      return "/super/dashboard";
    case "orgAdmin":
      return "/admin/dashboard";
    case "staff":
      return "/staff/dashboard";
    case "parent":
      return "/parent/dashboard";
    default:
      return "/login";
  }
};

/** @returns true when the current user is a super admin. */
export const isSuperAdmin = (): boolean => getUser()?.role === "superAdmin";

/** @returns true when the current user is an organization admin. */
export const isOrgAdmin = (): boolean => getUser()?.role === "orgAdmin";

/** @returns true when the current user is staff. */
export const isStaff = (): boolean => getUser()?.role === "staff";

/** @returns true when the current user is a parent. */
export const isParent = (): boolean => getUser()?.role === "parent";

/**
 * Checks whether the current user has a staff permission (admins always pass).
 */
export const canDo = (permission: keyof StaffPermissions): boolean => {
  const user = getUser();
  if (!user) {
    return false;
  }
  if (user.role === "superAdmin" || user.role === "orgAdmin") {
    return true;
  }
  if (user.role === "staff") {
    return !!user.staffPermissions?.[permission];
  }
  return false;
};
