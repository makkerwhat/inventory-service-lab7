require("dotenv").config();
const fs = require("fs");
const path = require("path");
const { Command } = require("commander");
const express = require("express");
const swaggerUi = require("swagger-ui-express");
const YAML = require("yamljs");
const pool = require("./db");
const {
  createUploadMiddleware,
  methodNotAllowed,
  parseId,
  removeFileIfExists,
} = require("./middleware");

const program = new Command();

program
  .requiredOption("-h, --host <host>", "Server host address")
  .requiredOption("-p, --port <port>", "Server port")
  .requiredOption("-c, --cache <path>", "Path to directory for cached photos");

program.parse(process.argv);
const options = program.opts();

const HOST = options.host;
const PORT = Number(options.port);
const CACHE_DIR = path.resolve(options.cache);

if (Number.isNaN(PORT) || PORT <= 0) {
  console.error("Error: --port must be a valid positive number.");
  process.exit(1);
}

if (!fs.existsSync(CACHE_DIR)) {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  console.log(`Created cache directory: ${CACHE_DIR}`);
}

const app = express();
const upload = createUploadMiddleware(CACHE_DIR);

app.use(express.json());
app.use(express.urlencoded({ extended: false }));

// Swagger UI
const openApiPath = path.resolve(__dirname, "../openapi.yaml");
if (fs.existsSync(openApiPath)) {
  const swaggerDocument = YAML.load(openApiPath);
  app.use("/docs", swaggerUi.serve, swaggerUi.setup(swaggerDocument));
}

function formatItem(req, row, includePhoto = true) {
  const baseUrl = `${req.protocol}://${req.get("host")}`;
  const photoUrl =
    row.photo_filename ? `${baseUrl}/inventory/${row.id}/photo` : null;

  const result = {
    id: row.id,
    name: row.name,
    description: row.description,
    created_at: row.created_at,
  };

  if (includePhoto) {
    result.photo_url = photoUrl;
  }

  return result;
}

function wantsHtml(req) {
  const accept = req.headers.accept || "";
  return accept.includes("text/html") && !accept.includes("application/json");
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// Health check
app.get("/health", async (req, res, next) => {
  try {
    const result = await pool.query("SELECT NOW() AS now");
    res.json({ status: "ok", db_time: result.rows[0].now });
  } catch (err) {
    next(err);
  }
});

// HTML форми
app
  .route("/RegisterForm.html")
  .get((req, res) => {
    res.sendFile(path.resolve(__dirname, "../public/RegisterForm.html"));
  })
  .all(methodNotAllowed(["GET"]));

app
  .route("/SearchForm.html")
  .get((req, res) => {
    res.sendFile(path.resolve(__dirname, "../public/SearchForm.html"));
  })
  .all(methodNotAllowed(["GET"]));

// POST /register (multipart/form-data)
app
  .route("/register")
  .post(upload.single("photo"), async (req, res, next) => {
    try {
      const name = typeof req.body.inventory_name === "string"
        ? req.body.inventory_name.trim()
        : "";
      const description = typeof req.body.description === "string"
        ? req.body.description.trim()
        : "";

      if (!name) {
        if (req.file) {
          removeFileIfExists(CACHE_DIR, req.file.filename);
        }
        return res.status(400).json({ error: "Field inventory_name is required" });
      }

      const photoFilename = req.file ? req.file.filename : null;
      const photoMimetype = req.file ? req.file.mimetype : null;

      const query = `
        INSERT INTO items (name, description, photo_filename, photo_mimetype)
        VALUES ($1, $2, $3, $4)
        RETURNING *
      `;
      const { rows } = await pool.query(query, [
        name,
        description,
        photoFilename,
        photoMimetype,
      ]);

      const item = formatItem(req, rows[0], true);
      res.set("Location", `/inventory/${item.id}`);

      if (wantsHtml(req)) {
        return res.status(201).send(`<!DOCTYPE html>
<html lang="uk">
<head><meta charset="UTF-8"><title>Річ зареєстровано</title></head>
<body style="font-family: system-ui, sans-serif; max-width: 520px; margin: 40px auto;">
  <h2>Річ успішно зареєстровано (ID: ${item.id})</h2>
  <p><strong>Назва:</strong> ${escapeHtml(item.name)}</p>
  <p><strong>Опис:</strong> ${escapeHtml(item.description || "—")}</p>
  ${item.photo_url ? `<p><img src="${item.photo_url}" alt="Фото" style="max-width: 100%; border-radius: 6px;"></p>` : "<p>Фото не завантажено</p>"}
  <p><a href="/RegisterForm.html">Зареєструвати ще</a> | <a href="/SearchForm.html">Пошук</a></p>
</body>
</html>`);
      }

      return res.status(201).json(item);
    } catch (err) {
      if (req.file) {
        removeFileIfExists(CACHE_DIR, req.file.filename);
      }
      next(err);
    }
  })
  .all(methodNotAllowed(["POST"]));

// GET /inventory
app
  .route("/inventory")
  .get(async (req, res, next) => {
    try {
      const { rows } = await pool.query("SELECT * FROM items ORDER BY id ASC");
      const items = rows.map((row) => formatItem(req, row, true));
      res.status(200).json(items);
    } catch (err) {
      next(err);
    }
  })
  .all(methodNotAllowed(["GET"]));

// GET, PUT, DELETE /inventory/:id
app
  .route("/inventory/:id")
  .get(async (req, res, next) => {
    try {
      const id = parseId(req.params.id);
      if (!id) {
        return res.status(400).json({ error: "Invalid item ID format" });
      }

      const { rows } = await pool.query("SELECT * FROM items WHERE id = $1", [id]);
      if (rows.length === 0) {
        return res.status(404).json({ error: `Item with ID ${id} not found` });
      }

      res.status(200).json(formatItem(req, rows[0], true));
    } catch (err) {
      next(err);
    }
  })
  .put(async (req, res, next) => {
    try {
      const id = parseId(req.params.id);
      if (!id) {
        return res.status(400).json({ error: "Invalid item ID format" });
      }

      const hasName = Object.prototype.hasOwnProperty.call(req.body || {}, "name");
      const hasDesc = Object.prototype.hasOwnProperty.call(req.body || {}, "description");

      if (!hasName && !hasDesc) {
        return res.status(400).json({ error: "Provide at least name or description to update" });
      }

      let newName;
      if (hasName) {
        if (typeof req.body.name !== "string" || !req.body.name.trim()) {
          return res.status(400).json({ error: "Field name cannot be empty" });
        }
        newName = req.body.name.trim();
      }

      let newDesc;
      if (hasDesc) {
        if (typeof req.body.description !== "string") {
          return res.status(400).json({ error: "Field description must be a string" });
        }
        newDesc = req.body.description.trim();
      }

      const existing = await pool.query("SELECT * FROM items WHERE id = $1", [id]);
      if (existing.rows.length === 0) {
        return res.status(404).json({ error: `Item with ID ${id} not found` });
      }

      const current = existing.rows[0];
      const finalName = hasName ? newName : current.name;
      const finalDesc = hasDesc ? newDesc : current.description;

      const { rows } = await pool.query(
        "UPDATE items SET name = $1, description = $2 WHERE id = $3 RETURNING *",
        [finalName, finalDesc, id]
      );

      res.status(200).json(formatItem(req, rows[0], true));
    } catch (err) {
      next(err);
    }
  })
  .delete(async (req, res, next) => {
    try {
      const id = parseId(req.params.id);
      if (!id) {
        return res.status(400).json({ error: "Invalid item ID format" });
      }

      const { rows } = await pool.query(
        "DELETE FROM items WHERE id = $1 RETURNING *",
        [id]
      );
      if (rows.length === 0) {
        return res.status(404).json({ error: `Item with ID ${id} not found` });
      }

      removeFileIfExists(CACHE_DIR, rows[0].photo_filename);
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  })
  .all(methodNotAllowed(["GET", "PUT", "DELETE"]));

// GET, PUT /inventory/:id/photo
app
  .route("/inventory/:id/photo")
  .get(async (req, res, next) => {
    try {
      const id = parseId(req.params.id);
      if (!id) {
        return res.status(400).json({ error: "Invalid item ID format" });
      }

      const { rows } = await pool.query("SELECT * FROM items WHERE id = $1", [id]);
      if (rows.length === 0) {
        return res.status(404).json({ error: `Item with ID ${id} not found` });
      }

      const item = rows[0];
      if (!item.photo_filename) {
        return res.status(404).json({ error: "Photo not uploaded for this item" });
      }

      const filePath = path.join(CACHE_DIR, item.photo_filename);
      if (!fs.existsSync(filePath)) {
        return res.status(404).json({ error: "Photo file missing on server" });
      }

      res.set("Content-Type", item.photo_mimetype || "image/jpeg");
      res.set("Content-Disposition", "inline");
      res.sendFile(filePath);
    } catch (err) {
      next(err);
    }
  })
  .put(upload.single("photo"), async (req, res, next) => {
    try {
      const id = parseId(req.params.id);
      if (!id) {
        if (req.file) removeFileIfExists(CACHE_DIR, req.file.filename);
        return res.status(400).json({ error: "Invalid item ID format" });
      }

      if (!req.file) {
        return res.status(400).json({ error: "Photo file is required" });
      }

      const existing = await pool.query("SELECT * FROM items WHERE id = $1", [id]);
      if (existing.rows.length === 0) {
        removeFileIfExists(CACHE_DIR, req.file.filename);
        return res.status(404).json({ error: `Item with ID ${id} not found` });
      }

      const oldFilename = existing.rows[0].photo_filename;
      const { rows } = await pool.query(
        "UPDATE items SET photo_filename = $1, photo_mimetype = $2 WHERE id = $3 RETURNING *",
        [req.file.filename, req.file.mimetype, id]
      );

      if (oldFilename && oldFilename !== req.file.filename) {
        removeFileIfExists(CACHE_DIR, oldFilename);
      }

      res.status(200).json(formatItem(req, rows[0], true));
    } catch (err) {
      if (req.file) removeFileIfExists(CACHE_DIR, req.file.filename);
      next(err);
    }
  })
  .all(methodNotAllowed(["GET", "PUT"]));

// POST /search (application/x-www-form-urlencoded)
app
  .route("/search")
  .post(async (req, res, next) => {
    try {
      const id = parseId(req.body.id);
      if (!id) {
        return res.status(400).json({ error: "Invalid or missing item ID" });
      }

      const includePhoto = req.body.has_photo === "on" || req.body.has_photo === "true";

      const { rows } = await pool.query("SELECT * FROM items WHERE id = $1", [id]);
      if (rows.length === 0) {
        return res.status(404).json({ error: `Item with ID ${id} not found` });
      }

      const item = formatItem(req, rows[0], includePhoto);

      if (wantsHtml(req)) {
        const photoBlock = includePhoto
          ? (item.photo_url
              ? `<p><strong>Посилання на фото:</strong> <a href="${item.photo_url}">${item.photo_url}</a></p><p><img src="${item.photo_url}" alt="Фото" style="max-width: 100%; border-radius: 6px;"></p>`
              : "<p><strong>Фото:</strong> не завантажено для цієї речі</p>")
          : "";

        return res.status(200).send(`<!DOCTYPE html>
<html lang="uk">
<head><meta charset="UTF-8"><title>Результат пошуку</title></head>
<body style="font-family: system-ui, sans-serif; max-width: 520px; margin: 40px auto;">
  <h2>Знайдена річ (ID: ${item.id})</h2>
  <p><strong>Назва:</strong> ${escapeHtml(item.name)}</p>
  <p><strong>Опис:</strong> ${escapeHtml(item.description || "—")}</p>
  ${photoBlock}
  <p><a href="/SearchForm.html">Новий пошук</a> | <a href="/RegisterForm.html">Реєстрація</a></p>
</body>
</html>`);
      }

      res.status(200).json(item);
    } catch (err) {
      next(err);
    }
  })
  .all(methodNotAllowed(["POST"]));

// Глобальний обробник помилок (включно з помилками multer та невалідним JSON)
app.use((err, req, res, next) => {
  if (err.type === "entity.parse.failed") {
    return res.status(400).json({ error: "Malformed JSON in request body" });
  }
  if (err.status === 400 || err.name === "MulterError") {
    return res.status(400).json({ error: err.message });
  }
  console.error(err);
  res.status(500).json({ error: "Internal server error" });
});

async function start() {
  try {
    await pool.query("SELECT 1");
    console.log("Connected to PostgreSQL successfully.");

    app.listen(PORT, HOST, () => {
      console.log(`Server running at http://${HOST}:${PORT}`);
      console.log(`Photo storage directory: ${CACHE_DIR}`);
    });
  } catch (err) {
    console.error("Failed to connect to PostgreSQL:", err.message);
    process.exit(1);
  }
}

start();
