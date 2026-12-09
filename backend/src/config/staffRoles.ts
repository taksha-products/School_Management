import type { StaffPermissions, StaffRole } from "../models/User";

export interface StaffRoleTemplate {
  role: StaffRole;
  label: string;
  description: string;
  permissions: StaffPermissions;
}

const none: StaffPermissions = {
  canCollectFees: false,
  canManageStudents: false,
  canViewReports: false,
  canManageBuses: false
};

/**
 * Ready-made staff roles. Picking one fills in these permissions; the admin can still
 * change individual permissions, which keeps the role as chosen.
 */
export const STAFF_ROLE_TEMPLATES: readonly StaffRoleTemplate[] = [
  {
    role: "teacher",
    label: "Teacher",
    description: "Teaches classes. Class tools arrive with class assignments.",
    permissions: { ...none }
  },
  {
    role: "accountant",
    label: "Accountant",
    description: "Collects fees and views reports.",
    permissions: { ...none, canCollectFees: true, canViewReports: true }
  },
  {
    role: "office",
    label: "Office staff",
    description: "Front office: student records and fee collection.",
    permissions: { ...none, canCollectFees: true, canManageStudents: true }
  },
  {
    role: "transport",
    label: "Transport in-charge",
    description: "Manages buses and live tracking.",
    permissions: { ...none, canManageBuses: true }
  },
  {
    role: "custom",
    label: "Custom",
    description: "Permissions chosen by the admin.",
    permissions: { ...none }
  }
];

export const staffRoleTemplate = (role: StaffRole): StaffRoleTemplate =>
  STAFF_ROLE_TEMPLATES.find((t) => t.role === role) ?? STAFF_ROLE_TEMPLATES[STAFF_ROLE_TEMPLATES.length - 1]!;

export const PERMISSION_KEYS: readonly (keyof StaffPermissions)[] = [
  "canCollectFees",
  "canManageStudents",
  "canViewReports",
  "canManageBuses"
];

/**
 * Builds a complete permission set: starts from the role's defaults and applies only
 * boolean overrides for known keys (anything else in the input is ignored).
 */
export const resolveStaffPermissions = (
  role: StaffRole,
  overrides: unknown
): StaffPermissions => {
  const result: StaffPermissions = { ...staffRoleTemplate(role).permissions };
  if (overrides && typeof overrides === "object") {
    for (const key of PERMISSION_KEYS) {
      const value = (overrides as Record<string, unknown>)[key];
      if (typeof value === "boolean") {
        result[key] = value;
      }
    }
  }
  return result;
};

export const samePermissions = (
  a: StaffPermissions | undefined,
  b: StaffPermissions | undefined
): boolean => PERMISSION_KEYS.every((key) => Boolean(a?.[key]) === Boolean(b?.[key]));
