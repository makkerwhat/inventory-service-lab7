const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const multer = require("multer");

function createUploadMiddleware(cacheDir) {
  const storage = multer.diskStorage({
    destination: (req, file, cb) => {
      cb(null, cacheDir);
    },
    filename: (req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase() || ".jpg";
      const uniqueName = crypto.randomUUID() + ext;
      cb(null, uniqueName);
    },
  });

  const fileFilter = (req, file, cb) => {
    if (file.mimetype && file.mimetype.startsWith("image/")) {
      cb(null, true);
    } else {
      const err = new Error("Only image files are allowed");
      err.status = 400;
      cb(err, false);
    }
  };

  return multer({
    storage,
    fileFilter,
    limits: { fileSize: 10 * 1024 * 1024 },
  });
}

function methodNotAllowed(allowedMethods) {
  return (req, res) => {
    res.set("Allow", allowedMethods.join(", "));
    res.status(405).json({
      error: `Method ${req.method} is not allowed for ${req.originalUrl}`,
    });
  };
}

function parseId(rawId) {
  if (!/^\d+$/.test(String(rawId))) {
    return null;
  }
  const id = Number(rawId);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function removeFileIfExists(cacheDir, filename) {
  if (!filename) return;
  const fullPath = path.join(cacheDir, filename);
  if (fs.existsSync(fullPath)) {
    fs.unlinkSync(fullPath);
  }
}

module.exports = {
  createUploadMiddleware,
  methodNotAllowed,
  parseId,
  removeFileIfExists,
};
