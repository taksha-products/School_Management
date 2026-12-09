import { Router, type Response } from "express";
import { Types } from "mongoose";

import { auth, type AuthenticatedRequest } from "../../middleware/auth";
import { noStore } from "../../middleware/noStore";
import { orgScope } from "../../middleware/orgScope";
import { isOrgAdmin } from "../../middleware/roleCheck";
import { STAFF_DOCUMENT_MAX_BYTES, uploadStaffDocument } from "../../middleware/uploadStaffDocument";
import { StaffAuditLog } from "../../models/StaffAuditLog";
import {
  STAFF_DOCUMENT_CATEGORIES,
  StaffDocument,
  type IStaffDocument,
  type StaffDocumentCategory
} from "../../models/StaffDocument";
import { SENSITIVE_FIELDS, StaffRecord, type SensitiveField } from "../../models/StaffRecord";
import { User, type IUser } from "../../models/User";
import {
  applyDetails,
  detectDocumentType,
  logStaffAudit,
  parseDetailsInput,
  readSensitive,
  toDetailsView,
  toDocumentView
} from "../../services/staffRecords";
import { asyncHandler } from "../../utils/asyncHandler";
import { fieldEncryptionReady } from "../../utils/fieldEncryption";
import { getScopedOrganizationId } from "../../utils/orgFilter";
import { toStaffView } from "./staff";

/**
 * A staff member's HR record: personal and employment details, bank and statutory numbers,
 * documents and the change history. Org admin only. Mounted at /api/org/staff, next to the
 * account routes.
 */
export const orgStaffDetailsRouter = Router();

const guard = [noStore, auth, orgScope, isOrgAdmin] as const;

const MAX_DOCUMENTS_PER_STAFF = 30;
const HISTORY_LIMIT = 30;

const orgIdOf = (req: AuthenticatedRequest, res: Response): Types.ObjectId =>
  new Types.ObjectId(getScopedOrganizationId(req, res)!);

const fail = (res: Response, status: number, message: string, code?: string): void => {
  res.status(status).json({ success: false, data: null, message, ...(code ? { code } : {}) });
};

const findStaff = async (req: AuthenticatedRequest, res: Response): Promise<IUser | null> => {
  const id = req.params.id;
  if (typeof id !== "string" || !Types.ObjectId.isValid(id)) return null;
  return User.findOne({ _id: id, organizationId: orgIdOf(req, res), role: "staff" });
};

const actorOf = async (req: AuthenticatedRequest) => {
  const actor = await User.findById(req.user!.userId).select("name").lean();
  return { actorId: req.user!.userId, actorName: actor?.name ?? "Admin" };
};

const historyOf = async (orgId: Types.ObjectId, userId: Types.ObjectId) =>
  (
    await StaffAuditLog.find({ organizationId: orgId, userId })
      .sort({ createdAt: -1, _id: -1 })
      .limit(HISTORY_LIMIT)
      .lean()
  ).map((entry) => ({
    _id: entry._id.toString(),
    action: entry.action,
    fields: entry.fields,
    note: entry.note ?? null,
    actorName: entry.actorName,
    createdAt: entry.createdAt
  }));

const documentsOf = async (orgId: Types.ObjectId, userId: Types.ObjectId) =>
  (await StaffDocument.find({ organizationId: orgId, userId }).sort({ createdAt: -1, _id: -1 })).map(
    toDocumentView
  );

/** Everything the staff profile screen shows, in one response. */
const fullProfile = async (orgId: Types.ObjectId, user: IUser) => {
  const [record, documents, history] = await Promise.all([
    StaffRecord.findOne({ organizationId: orgId, userId: user._id }),
    documentsOf(orgId, user._id),
    historyOf(orgId, user._id)
  ]);
  return { staff: toStaffView(user), details: toDetailsView(record), documents, history };
};

/** GET /api/org/staff/:id/details — the full staff profile (sensitive numbers masked). */
orgStaffDetailsRouter.get(
  "/:id/details",
  ...guard,
  asyncHandler(async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const user = await findStaff(authReq, res);
    if (!user) {
      fail(res, 404, "Staff member not found");
      return;
    }
    res.json({ success: true, data: await fullProfile(orgIdOf(authReq, res), user), message: "Staff profile" });
  })
);

/**
 * PUT /api/org/staff/:id/details — edits HR details. Fields left out are kept; null or ""
 * clears a field. Sensitive numbers are encrypted; the change history records which fields
 * changed, never the values.
 */
orgStaffDetailsRouter.put(
  "/:id/details",
  ...guard,
  asyncHandler(async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const orgId = orgIdOf(authReq, res);
    const user = await findStaff(authReq, res);
    if (!user) {
      fail(res, 404, "Staff member not found");
      return;
    }

    const parsed = parseDetailsInput((req.body ?? {}) as Record<string, unknown>);
    if (!parsed.ok) {
      fail(res, 400, parsed.message, "VALIDATION");
      return;
    }
    const settingSensitive = Object.values(parsed.value.sensitive).some((c) => c && "set" in c);
    if (settingSensitive && !fieldEncryptionReady()) {
      fail(
        res,
        503,
        "Secure storage is not set up on the server, so bank and statutory numbers can't be saved yet.",
        "ENCRYPTION_NOT_CONFIGURED"
      );
      return;
    }

    const record =
      (await StaffRecord.findOne({ organizationId: orgId, userId: user._id })) ??
      new StaffRecord({ organizationId: orgId, userId: user._id });
    const changed = applyDetails(record, parsed.value);

    if (changed.length > 0) {
      record.updatedBy = new Types.ObjectId(authReq.user!.userId);
      await record.save();
      await logStaffAudit({
        organizationId: orgId,
        userId: user._id,
        ...(await actorOf(authReq)),
        action: "details.update",
        fields: changed
      });
    }

    res.json({
      success: true,
      data: await fullProfile(orgId, user),
      message: changed.length > 0 ? "Details saved" : "Nothing changed"
    });
  })
);

/**
 * POST /api/org/staff/:id/details/reveal { field } — the full value of one sensitive number,
 * for checking it. Every look is recorded in the history.
 */
orgStaffDetailsRouter.post(
  "/:id/details/reveal",
  ...guard,
  asyncHandler(async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const orgId = orgIdOf(authReq, res);
    const { field } = (req.body ?? {}) as { field?: unknown };
    if (typeof field !== "string" || !(SENSITIVE_FIELDS as readonly string[]).includes(field)) {
      fail(res, 400, `field must be one of: ${SENSITIVE_FIELDS.join(", ")}`, "VALIDATION");
      return;
    }
    const user = await findStaff(authReq, res);
    if (!user) {
      fail(res, 404, "Staff member not found");
      return;
    }

    const record = await StaffRecord.findOne({ organizationId: orgId, userId: user._id });
    if (!record?.[field as SensitiveField]) {
      fail(res, 404, "This number has not been added", "NOT_SET");
      return;
    }
    const value = readSensitive(record, field as SensitiveField);
    if (value === null) {
      fail(res, 500, "This number can't be read. Enter it again.", "UNREADABLE");
      return;
    }

    await logStaffAudit({
      organizationId: orgId,
      userId: user._id,
      ...(await actorOf(authReq)),
      action: "sensitive.view",
      fields: [field]
    });
    res.json({ success: true, data: { field, value }, message: "Value shown" });
  })
);

const cleanFileName = (name: string, ext: string): string => {
  const base = name
    .split(/[\\/]/)
    .pop()!
    .replace(/[^\p{L}\p{N} ._()-]/gu, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
  const stem = base.replace(/\.[^.]*$/, "") || "document";
  return `${stem}.${ext}`;
};

/**
 * POST /api/org/staff/:id/documents (multipart: file, category, title) — keeps a PDF or
 * image (max 5 MB) on the staff member's record.
 */
orgStaffDetailsRouter.post(
  "/:id/documents",
  ...guard,
  (req, res, next) => {
    uploadStaffDocument(req, res, (error: unknown) => {
      if (!error) {
        next();
        return;
      }
      const e = error as { code?: string; message?: string };
      const message =
        e.code === "LIMIT_FILE_SIZE"
          ? `The file is too large. The limit is ${STAFF_DOCUMENT_MAX_BYTES / (1024 * 1024)} MB.`
          : (e.message ?? "Could not read the upload");
      fail(res, 400, message, "UPLOAD_INVALID");
    });
  },
  asyncHandler(async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const orgId = orgIdOf(authReq, res);
    const user = await findStaff(authReq, res);
    if (!user) {
      fail(res, 404, "Staff member not found");
      return;
    }

    const file = req.file;
    if (!file) {
      fail(res, 400, "Choose a file to upload", "VALIDATION");
      return;
    }
    const detected = detectDocumentType(file.buffer);
    if (!detected) {
      fail(res, 400, "Upload a PDF, JPG, PNG or WebP file", "UPLOAD_INVALID");
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const category = body.category;
    if (typeof category !== "string" || !(STAFF_DOCUMENT_CATEGORIES as readonly string[]).includes(category)) {
      fail(res, 400, "Choose what kind of document this is", "VALIDATION");
      return;
    }
    const title = typeof body.title === "string" ? body.title.trim().replace(/\s+/g, " ").slice(0, 100) : "";

    const count = await StaffDocument.countDocuments({ organizationId: orgId, userId: user._id });
    if (count >= MAX_DOCUMENTS_PER_STAFF) {
      fail(res, 400, `A staff member can have up to ${MAX_DOCUMENTS_PER_STAFF} documents. Delete an old one first.`, "LIMIT");
      return;
    }

    const fileName = cleanFileName(file.originalname, detected.ext);
    const doc = await StaffDocument.create({
      organizationId: orgId,
      userId: user._id,
      category: category as StaffDocumentCategory,
      title: title || fileName,
      fileName,
      mimeType: detected.mimeType,
      size: file.size,
      data: file.buffer,
      uploadedBy: new Types.ObjectId(authReq.user!.userId)
    });

    await logStaffAudit({
      organizationId: orgId,
      userId: user._id,
      ...(await actorOf(authReq)),
      action: "document.upload",
      fields: [category],
      note: doc.title
    });

    res.status(201).json({ success: true, data: toDocumentView(doc), message: "Document uploaded" });
  })
);

/** Sends a stored document. `?download=1` saves it; otherwise it opens in the browser. */
export const sendStaffDocument = async (
  req: AuthenticatedRequest,
  res: Response,
  filter: { organizationId: Types.ObjectId; userId: Types.ObjectId }
): Promise<void> => {
  const docId = req.params.docId;
  if (typeof docId !== "string" || !Types.ObjectId.isValid(docId)) {
    fail(res, 404, "Document not found");
    return;
  }
  const doc = (await StaffDocument.findOne({ _id: docId, ...filter }).select("+data")) as IStaffDocument | null;
  if (!doc) {
    fail(res, 404, "Document not found");
    return;
  }
  const disposition = req.query.download === "1" ? "attachment" : "inline";
  const asciiName = doc.fileName.replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "");
  res.setHeader("Content-Type", doc.mimeType);
  res.setHeader("Content-Length", String(doc.data.length));
  res.setHeader(
    "Content-Disposition",
    `${disposition}; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(doc.fileName)}`
  );
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Content-Security-Policy", "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox");
  res.setHeader("Cache-Control", "private, no-store");
  res.end(doc.data);
};

/** GET /api/org/staff/:id/documents/:docId/file — opens or downloads a document. */
orgStaffDetailsRouter.get(
  "/:id/documents/:docId/file",
  ...guard,
  asyncHandler(async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const user = await findStaff(authReq, res);
    if (!user) {
      fail(res, 404, "Staff member not found");
      return;
    }
    await sendStaffDocument(authReq, res, { organizationId: orgIdOf(authReq, res), userId: user._id });
  })
);

/** DELETE /api/org/staff/:id/documents/:docId — removes a document for good. */
orgStaffDetailsRouter.delete(
  "/:id/documents/:docId",
  ...guard,
  asyncHandler(async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const orgId = orgIdOf(authReq, res);
    const user = await findStaff(authReq, res);
    const docId = req.params.docId;
    if (!user || typeof docId !== "string" || !Types.ObjectId.isValid(docId)) {
      fail(res, 404, "Document not found");
      return;
    }
    const doc = await StaffDocument.findOneAndDelete({ _id: docId, organizationId: orgId, userId: user._id });
    if (!doc) {
      fail(res, 404, "Document not found");
      return;
    }
    await logStaffAudit({
      organizationId: orgId,
      userId: user._id,
      ...(await actorOf(authReq)),
      action: "document.delete",
      fields: [doc.category],
      note: doc.title
    });
    res.json({ success: true, data: null, message: "Document deleted" });
  })
);
