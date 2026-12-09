import type { Types } from "mongoose";

import { StaffAuditLog, type StaffAuditAction } from "../models/StaffAuditLog";
import type { IStaffDocument } from "../models/StaffDocument";
import {
  BLOOD_GROUPS,
  EMPLOYMENT_TYPES,
  GENDERS,
  SENSITIVE_FIELDS,
  type BloodGroup,
  type EmploymentType,
  type Gender,
  type IStaffRecord,
  type SensitiveField
} from "../models/StaffRecord";
import { decryptField, encryptField } from "../utils/fieldEncryption";
import { normalizeIndianMobile } from "../utils/phone";

/** Labels used in the change history; also the list of fields an admin can edit. */
export const DETAIL_FIELD_LABELS: Record<string, string> = {
  dateOfBirth: "Date of birth",
  gender: "Gender",
  bloodGroup: "Blood group",
  address: "Address",
  emergencyContact: "Emergency contact",
  qualification: "Qualification",
  previousExperienceYears: "Experience before joining",
  employmentType: "Employment type",
  bankAccountHolder: "Account holder name",
  bankName: "Bank name",
  ifsc: "IFSC",
  bankAccountNumber: "Bank account number",
  pan: "PAN",
  uan: "UAN (PF)",
  esiNumber: "ESI number"
};

/** Validation rules for the sensitive fields, after spaces are removed and letters upper-cased. */
const SENSITIVE_RULES: Record<SensitiveField, { pattern: RegExp; message: string }> = {
  bankAccountNumber: { pattern: /^\d{9,18}$/, message: "Bank account number must be 9 to 18 digits" },
  pan: { pattern: /^[A-Z]{5}\d{4}[A-Z]$/, message: "PAN must look like ABCDE1234F" },
  uan: { pattern: /^\d{12}$/, message: "UAN must be 12 digits" },
  esiNumber: { pattern: /^\d{10}$/, message: "ESI number must be 10 digits" }
};

const IFSC_PATTERN = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const PINCODE_PATTERN = /^[1-9]\d{5}$/;
const SHORT_TEXT = 100;
const LONG_TEXT = 200;

/** One parsed field: a value to set, or null to clear it. */
type FieldChange<T> = { set: T } | { clear: true };

export interface ParsedDetails {
  plain: Partial<Record<string, FieldChange<unknown>>>;
  sensitive: Partial<Record<SensitiveField, FieldChange<string>>>;
}

type ParseResult = { ok: true; value: ParsedDetails } | { ok: false; message: string };

const isBlank = (value: unknown): boolean =>
  value === null || (typeof value === "string" && value.trim() === "");

const text = (value: unknown, max: number, label: string): string | { error: string } => {
  if (typeof value !== "string") return { error: `${label} must be text` };
  const trimmed = value.trim().replace(/\s+/g, " ");
  if (trimmed.length > max) return { error: `${label} is too long` };
  return trimmed;
};

const parseDateOfBirth = (value: unknown): Date | { error: string } => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {
    return { error: "Date of birth must be a date (YYYY-MM-DD)" };
  }
  const date = new Date(`${value.trim()}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime())) return { error: "Date of birth is not valid" };
  const age = (Date.now() - date.getTime()) / (365.25 * 24 * 3600 * 1000);
  if (age < 16 || age > 100) return { error: "Check the date of birth: age must be 16 to 100 years" };
  return date;
};

const parseEnum = <T extends string>(value: unknown, allowed: readonly T[], label: string): T | { error: string } =>
  typeof value === "string" && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : { error: `${label} must be one of: ${allowed.join(", ")}` };

const parseExperience = (value: unknown): number | { error: string } => {
  const num = typeof value === "number" ? value : typeof value === "string" ? Number(value.trim()) : Number.NaN;
  if (!Number.isFinite(num) || num < 0 || num > 60) {
    return { error: "Experience must be a number of years from 0 to 60" };
  }
  return Math.round(num * 10) / 10;
};

const parseObject = (
  value: unknown,
  label: string,
  fields: Record<string, (v: unknown) => string | { error: string }>
): Record<string, string> | null | { error: string } => {
  if (value === null) return null;
  if (typeof value !== "object" || Array.isArray(value)) return { error: `${label} must be an object` };
  const input = value as Record<string, unknown>;
  const out: Record<string, string> = {};
  for (const [key, parse] of Object.entries(fields)) {
    const raw = input[key];
    if (raw === undefined || isBlank(raw)) continue;
    const parsed = parse(raw);
    if (typeof parsed !== "string") return parsed;
    if (parsed) out[key] = parsed;
  }
  return Object.keys(out).length ? out : null;
};

const parseAddress = (value: unknown) =>
  parseObject(value, "Address", {
    line1: (v) => text(v, LONG_TEXT, "Address line 1"),
    line2: (v) => text(v, LONG_TEXT, "Address line 2"),
    city: (v) => text(v, SHORT_TEXT, "City"),
    state: (v) => text(v, SHORT_TEXT, "State"),
    pincode: (v) => {
      const pin = typeof v === "string" ? v.replace(/\s/g, "") : String(v);
      return PINCODE_PATTERN.test(pin) ? pin : { error: "PIN code must be 6 digits" };
    }
  });

const parseEmergencyContact = (value: unknown) =>
  parseObject(value, "Emergency contact", {
    name: (v) => text(v, SHORT_TEXT, "Emergency contact name"),
    relation: (v) => text(v, SHORT_TEXT, "Relation"),
    phone: (v) =>
      (typeof v === "string" && normalizeIndianMobile(v)) || {
        error: "Emergency contact phone must be a 10-digit Indian mobile number"
      }
  });

/**
 * Validates an edit of a staff member's HR details. A field left out is kept; a field sent
 * as null or "" is cleared. Unknown fields are ignored.
 */
export const parseDetailsInput = (body: Record<string, unknown>): ParseResult => {
  const plain: ParsedDetails["plain"] = {};
  const sensitive: ParsedDetails["sensitive"] = {};

  const parsers: Record<string, (v: unknown) => unknown> = {
    dateOfBirth: parseDateOfBirth,
    gender: (v) => parseEnum<Gender>(v, GENDERS, "Gender"),
    bloodGroup: (v) => parseEnum<BloodGroup>(v, BLOOD_GROUPS, "Blood group"),
    employmentType: (v) => parseEnum<EmploymentType>(v, EMPLOYMENT_TYPES, "Employment type"),
    qualification: (v) => text(v, LONG_TEXT, "Qualification"),
    previousExperienceYears: parseExperience,
    bankAccountHolder: (v) => text(v, SHORT_TEXT, "Account holder name"),
    bankName: (v) => text(v, SHORT_TEXT, "Bank name"),
    ifsc: (v) => {
      const code = typeof v === "string" ? v.replace(/\s/g, "").toUpperCase() : "";
      return IFSC_PATTERN.test(code) ? code : { error: "IFSC must look like SBIN0001234" };
    }
  };

  for (const [field, parse] of Object.entries(parsers)) {
    const raw = body[field];
    if (raw === undefined) continue;
    if (isBlank(raw)) {
      plain[field] = { clear: true };
      continue;
    }
    const parsed = parse(raw);
    if (parsed && typeof parsed === "object" && "error" in parsed) {
      return { ok: false, message: (parsed as { error: string }).error };
    }
    plain[field] = parsed === "" ? { clear: true } : { set: parsed };
  }

  for (const [field, parse] of [
    ["address", parseAddress],
    ["emergencyContact", parseEmergencyContact]
  ] as const) {
    const raw = body[field];
    if (raw === undefined) continue;
    const parsed = parse(raw);
    if (parsed && "error" in parsed) return { ok: false, message: parsed.error as string };
    plain[field] = parsed ? { set: parsed } : { clear: true };
  }

  for (const field of SENSITIVE_FIELDS) {
    const raw = body[field];
    if (raw === undefined) continue;
    if (isBlank(raw)) {
      sensitive[field] = { clear: true };
      continue;
    }
    if (typeof raw !== "string") return { ok: false, message: SENSITIVE_RULES[field].message };
    const value = raw.replace(/[\s-]/g, "").toUpperCase();
    if (!SENSITIVE_RULES[field].pattern.test(value)) {
      return { ok: false, message: SENSITIVE_RULES[field].message };
    }
    sensitive[field] = { set: value };
  }

  return { ok: true, value: { plain, sensitive } };
};

/** Reads a sensitive value back; null when unset or unreadable (for example a changed key). */
export const readSensitive = (record: IStaffRecord | null, field: SensitiveField): string | null => {
  const stored = record?.[field];
  if (!stored?.enc) return null;
  try {
    return decryptField(stored.enc);
  } catch {
    return null;
  }
};

const sameValue = (a: unknown, b: unknown): boolean => {
  if (a instanceof Date || b instanceof Date) {
    return a instanceof Date && b instanceof Date && a.getTime() === b.getTime();
  }
  if (a && b && typeof a === "object" && typeof b === "object") {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    return [...keys].every((k) => sameValue((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
  }
  return (a ?? null) === (b ?? null);
};

const plainObject = (value: unknown): unknown => {
  if (value && typeof value === "object" && "toObject" in value && typeof value.toObject === "function") {
    return value.toObject();
  }
  return value;
};

/**
 * Applies parsed changes to the record. Returns the names of the fields that actually
 * changed (never their values).
 */
export const applyDetails = (record: IStaffRecord, input: ParsedDetails): string[] => {
  const changed: string[] = [];
  const target = record as unknown as Record<string, unknown>;

  for (const [field, change] of Object.entries(input.plain)) {
    if (!change) continue;
    const current = plainObject(target[field]);
    if ("clear" in change) {
      if (current !== undefined && current !== null) {
        record.set(field, undefined);
        changed.push(field);
      }
    } else if (!sameValue(current, change.set)) {
      record.set(field, change.set);
      changed.push(field);
    }
  }

  for (const field of SENSITIVE_FIELDS) {
    const change = input.sensitive[field];
    if (!change) continue;
    const current = readSensitive(record, field);
    if ("clear" in change) {
      if (record[field]) {
        record.set(field, undefined);
        changed.push(field);
      }
    } else if (current !== change.set || !record[field]) {
      record.set(field, { enc: encryptField(change.set), last4: change.set.slice(-4) });
      changed.push(field);
    }
  }

  return changed;
};

const masked = (record: IStaffRecord | null, field: SensitiveField): string | null => {
  const last4 = record?.[field]?.last4;
  return last4 ? `••••${last4}` : null;
};

/** What the screens get: sensitive fields masked to their last four characters. */
export const toDetailsView = (record: IStaffRecord | null) => ({
  dateOfBirth: record?.dateOfBirth ?? null,
  gender: record?.gender ?? null,
  bloodGroup: record?.bloodGroup ?? null,
  address: record?.address ? plainObject(record.address) : null,
  emergencyContact: record?.emergencyContact ? plainObject(record.emergencyContact) : null,
  qualification: record?.qualification ?? null,
  previousExperienceYears: record?.previousExperienceYears ?? null,
  employmentType: record?.employmentType ?? null,
  bankAccountHolder: record?.bankAccountHolder ?? null,
  bankName: record?.bankName ?? null,
  ifsc: record?.ifsc ?? null,
  bankAccountNumber: masked(record, "bankAccountNumber"),
  pan: masked(record, "pan"),
  uan: masked(record, "uan"),
  esiNumber: masked(record, "esiNumber"),
  updatedAt: (record as (IStaffRecord & { updatedAt?: Date }) | null)?.updatedAt ?? null
});

export const toDocumentView = (doc: IStaffDocument) => ({
  _id: doc._id.toString(),
  category: doc.category,
  title: doc.title,
  fileName: doc.fileName,
  mimeType: doc.mimeType,
  size: doc.size,
  createdAt: doc.createdAt
});

export const logStaffAudit = async (entry: {
  organizationId: Types.ObjectId;
  userId: Types.ObjectId;
  actorId: string;
  actorName: string;
  action: StaffAuditAction;
  fields?: string[];
  note?: string;
}): Promise<void> => {
  await StaffAuditLog.create({ ...entry, fields: entry.fields ?? [] });
};

/** Allowed document types, recognised by their first bytes rather than the browser's label. */
export const detectDocumentType = (buffer: Buffer): { mimeType: string; ext: string } | null => {
  if (buffer.length >= 5 && buffer.subarray(0, 5).toString("latin1") === "%PDF-") {
    return { mimeType: "application/pdf", ext: "pdf" };
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mimeType: "image/jpeg", ext: "jpg" };
  }
  if (
    buffer.length >= 8 &&
    buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    return { mimeType: "image/png", ext: "png" };
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString("latin1") === "RIFF" &&
    buffer.subarray(8, 12).toString("latin1") === "WEBP"
  ) {
    return { mimeType: "image/webp", ext: "webp" };
  }
  return null;
};
