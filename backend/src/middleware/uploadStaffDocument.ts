import multer from "multer";

export const STAFF_DOCUMENT_MAX_BYTES = 5 * 1024 * 1024;

const allowedMimeTypes = ["application/pdf", "image/jpeg", "image/png", "image/webp"];

/** One PDF or image (max 5 MB), kept in memory. The route checks the real type from its bytes. */
export const uploadStaffDocument = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: STAFF_DOCUMENT_MAX_BYTES, files: 1, fields: 5 },
  fileFilter: (_req, file, cb) => {
    if (allowedMimeTypes.includes(file.mimetype)) {
      cb(null, true);
      return;
    }
    cb(new Error("Upload a PDF, JPG, PNG or WebP file"));
  }
}).single("file");
