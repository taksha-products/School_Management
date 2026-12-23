import { body } from "express-validator";

import { TRACKER_ID_PATTERN } from "../services/busTrackerService";

/** Limits keep stored text sane and block oversized payloads. */
export const BUS_FIELD_LIMITS = {
  busNumber: 30,
  routeName: 100,
  routeNumber: 20,
  routeSource: 100,
  routeDestination: 100,
  driverName: 100,
  driverPhone: 20,
  stopName: 100
} as const;

export interface NormalizedBusStop {
  name: string;
  order: number;
  fareFromSource: number;
}

/**
 * Sanitizes an incoming stops payload: trim names, coerce numbers, sort by order,
 * and reject empty / duplicate names.
 */
export const normalizeBusStops = (raw: unknown): NormalizedBusStop[] => {
  if (raw === undefined || raw === null) {
    return [];
  }
  if (!Array.isArray(raw)) {
    throw Object.assign(new Error("stops must be an array"), { statusCode: 400 });
  }
  if (raw.length > 50) {
    throw Object.assign(new Error("A route can have at most 50 stops"), { statusCode: 400 });
  }

  const stops = raw.map((item, index) => {
    if (!item || typeof item !== "object") {
      throw Object.assign(new Error(`Stop ${index + 1} is invalid`), { statusCode: 400 });
    }
    const row = item as Record<string, unknown>;
    const name = String(row.name ?? "").trim();
    if (!name) {
      throw Object.assign(new Error(`Stop ${index + 1} name is required`), { statusCode: 400 });
    }
    if (name.length > BUS_FIELD_LIMITS.stopName) {
      throw Object.assign(
        new Error(`Stop name must be at most ${BUS_FIELD_LIMITS.stopName} characters`),
        { statusCode: 400 }
      );
    }
    const fareFromSource = Number(row.fareFromSource);
    if (!Number.isFinite(fareFromSource) || fareFromSource < 0) {
      throw Object.assign(
        new Error(`Stop "${name}" needs a valid fare from source (≥ 0)`),
        { statusCode: 400 }
      );
    }
    const orderRaw = row.order;
    const order =
      orderRaw === undefined || orderRaw === null || orderRaw === ""
        ? index
        : Number(orderRaw);
    if (!Number.isFinite(order) || order < 0) {
      throw Object.assign(new Error(`Stop "${name}" has an invalid order`), { statusCode: 400 });
    }
    return { name, order, fareFromSource: Math.round(fareFromSource) };
  });

  const seen = new Set<string>();
  for (const stop of stops) {
    const key = stop.name.toLowerCase();
    if (seen.has(key)) {
      throw Object.assign(new Error(`Duplicate stop name: ${stop.name}`), { statusCode: 400 });
    }
    seen.add(key);
  }

  return [...stops]
    .sort((a, b) => a.order - b.order)
    .map((stop, index) => ({ ...stop, order: index + 1 }));
};

/** A required, non-blank string of bounded length (rejects objects, arrays and numbers). */
const requiredText = (field: keyof typeof BUS_FIELD_LIMITS) =>
  body(field)
    .isString()
    .withMessage(`${field} must be text`)
    .bail()
    .trim()
    .notEmpty()
    .withMessage(`${field} is required`)
    .isLength({ max: BUS_FIELD_LIMITS[field] })
    .withMessage(`${field} must be at most ${BUS_FIELD_LIMITS[field]} characters`);

/** Same rules for updates, where the field may be absent. */
const optionalText = (field: keyof typeof BUS_FIELD_LIMITS) =>
  body(field)
    .optional()
    .isString()
    .withMessage(`${field} must be text`)
    .bail()
    .trim()
    .notEmpty()
    .withMessage(`${field} cannot be blank`)
    .isLength({ max: BUS_FIELD_LIMITS[field] })
    .withMessage(`${field} must be at most ${BUS_FIELD_LIMITS[field]} characters`);

const optionalNullableText = (field: "routeSource" | "routeDestination" | "routeNumber") =>
  body(field)
    .optional({ values: "null" })
    .isString()
    .withMessage(`${field} must be text`)
    .bail()
    .isLength({ max: BUS_FIELD_LIMITS[field] })
    .withMessage(`${field} must be at most ${BUS_FIELD_LIMITS[field]} characters`);

const routeNumberRule = optionalNullableText("routeNumber");

const trackerIdRule = body("trackerId")
  .optional({ values: "null" })
  .isString()
  .withMessage("trackerId must be a string")
  .bail()
  .custom((value: string) => value.trim() === "" || TRACKER_ID_PATTERN.test(value.trim()))
  .withMessage(
    "trackerId must be 3-64 characters: letters, digits, dots, dashes, colons or underscores"
  );

const stopsRule = body("stops")
  .optional()
  .custom((value) => {
    normalizeBusStops(value);
    return true;
  });

export const createBusValidation = [
  requiredText("busNumber"),
  requiredText("routeName"),
  requiredText("driverName"),
  body("driverPhone")
    .isString()
    .withMessage("driverPhone must be text")
    .bail()
    .isMobilePhone("en-IN")
    .withMessage("driverPhone must be a valid Indian mobile number"),
  body("capacity").isInt({ min: 1, max: 100 }).withMessage("capacity must be between 1 and 100"),
  optionalNullableText("routeSource"),
  optionalNullableText("routeDestination"),
  routeNumberRule,
  stopsRule,
  trackerIdRule
];

export const updateBusValidation = [
  optionalText("busNumber"),
  optionalText("routeName"),
  optionalText("driverName"),
  // Phone format is not re-checked on edit so existing buses stay editable.
  body("driverPhone")
    .optional()
    .isString()
    .withMessage("driverPhone must be text")
    .bail()
    .isLength({ min: 1, max: BUS_FIELD_LIMITS.driverPhone })
    .withMessage(`driverPhone must be at most ${BUS_FIELD_LIMITS.driverPhone} characters`),
  body("capacity").optional().isInt({ min: 1, max: 100 }).withMessage("capacity must be between 1 and 100"),
  body("status").optional().isIn(["active", "inactive"]).withMessage("status must be active or inactive"),
  optionalNullableText("routeSource"),
  optionalNullableText("routeDestination"),
  routeNumberRule,
  stopsRule,
  trackerIdRule
];
