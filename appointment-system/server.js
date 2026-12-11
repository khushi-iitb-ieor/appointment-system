/**
 * HTTP server: REST API + Server-Sent Events + static files.
 * Only Node.js built-ins are used here (no Express / WebSocket packages).
 */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as store from "./src/store.js";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(ROOT, "public");
const NODE_MODULES = path.join(ROOT, "node_modules");
const PORT = Number(process.env.PORT) || 3000;

// Browser-side ES modules served straight from node_modules (no bundler).
const VENDOR_ALLOW = ["@keshavsoft/json-to-tag/", "json-traversal/", "json-to-tag-validate/"];

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

// ---------- real-time channel (Server-Sent Events) ----------
const clients = new Set();

const broadcast = (kind, appointment = null) => {
  const payload = JSON.stringify({
    kind,
    appointment,
    current: store.current(),
    stats: store.stats(),
  });
  for (const res of clients) res.write(`event: change\ndata: ${payload}\n\n`);
};

const openEventStream = (req, res) => {
  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
  });
  res.write("retry: 2000\n\n");
  clients.add(res);
  req.on("close", () => clients.delete(res));
};

setInterval(() => {
  for (const res of clients) res.write(": keep-alive\n\n");
}, 25000).unref();

// ---------- helpers ----------
const sendJson = (res, status, body) => {
  res.writeHead(status, { "Content-Type": MIME[".json"], "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
};

const readBody = (req) =>
  new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 10_000) {
        reject(new store.AppError("Request body too large.", 413));
        req.destroy();
      }
    });
    req.on("end", () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new store.AppError("Body must be valid JSON."));
      }
    });
    req.on("error", reject);
  });

/** Resolve a URL path inside `baseDir`; returns null if it escapes it. */
const safeJoin = (baseDir, urlPath) => {
  const target = path.normalize(path.join(baseDir, decodeURIComponent(urlPath)));
  return target.startsWith(baseDir + path.sep) || target === baseDir ? target : null;
};

const serveFile = (res, filePath) => {
  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { "Content-Type": "text/plain" });
      return res.end("Not found");
    }
    const type = MIME[path.extname(filePath).toLowerCase()] || "application/octet-stream";
    res.writeHead(200, { "Content-Type": type, "Cache-Control": "no-store" });
    fs.createReadStream(filePath).pipe(res);
  });
};

// ---------- API ----------
const handleApi = async (req, res, pathname) => {
  const method = req.method;
  const parts = pathname.split("/").filter(Boolean); // ["api", "appointments", "3", "call"]

  if (pathname === "/api/events" && method === "GET") return openEventStream(req, res);

  if (pathname === "/api/current" && method === "GET") {
    return sendJson(res, 200, { current: store.current(), stats: store.stats() });
  }

  if (parts[1] !== "appointments") return sendJson(res, 404, { error: "Unknown API route." });

  // /api/appointments
  if (parts.length === 2) {
    if (method === "GET") return sendJson(res, 200, { appointments: store.list(), stats: store.stats() });
    if (method === "POST") {
      const created = store.register(await readBody(req));
      broadcast("registered", created);
      return sendJson(res, 201, { appointment: created });
    }
  }

  // /api/appointments/:id
  if (parts.length === 3) {
    if (method === "GET") return sendJson(res, 200, { appointment: store.get(parts[2]) });
    if (method === "PATCH" || method === "PUT") {
      const updated = store.update(parts[2], await readBody(req));
      broadcast("updated", updated);
      return sendJson(res, 200, { appointment: updated });
    }
    if (method === "DELETE") {
      const removed = store.remove(parts[2]);
      broadcast("deleted", removed);
      return sendJson(res, 200, { appointment: removed });
    }
  }

  // /api/appointments/:id/call
  if (parts.length === 4 && parts[3] === "call" && method === "POST") {
    const called = store.call(parts[2]);
    broadcast("called", called);
    return sendJson(res, 200, { appointment: called });
  }

  return sendJson(res, 404, { error: "Unknown API route." });
};

// ---------- router ----------
const server = http.createServer(async (req, res) => {
  try {
    const { pathname } = new URL(req.url, `http://${req.headers.host || "localhost"}`);

    if (pathname.startsWith("/api/")) return await handleApi(req, res, pathname);

    if (pathname.startsWith("/vendor/")) {
      const rel = pathname.slice("/vendor/".length);
      if (!VENDOR_ALLOW.some((p) => rel.startsWith(p)) || !/\.(js|json)$/.test(rel)) {
        res.writeHead(403);
        return res.end("Forbidden");
      }
      const file = safeJoin(NODE_MODULES, rel);
      return file ? serveFile(res, file) : (res.writeHead(403), res.end("Forbidden"));
    }

    const pages = { "/": "doctor.html", "/doctor": "doctor.html", "/display": "display.html" };
    const rel = pages[pathname] || pathname.slice(1);
    const file = safeJoin(PUBLIC_DIR, rel);
    if (!file) {
      res.writeHead(403);
      return res.end("Forbidden");
    }
    return serveFile(res, file);
  } catch (err) {
    const status = err.status || 500;
    if (status === 500) console.error(err);
    if (!res.headersSent) sendJson(res, status, { error: status === 500 ? "Internal server error." : err.message });
  }
});

server.listen(PORT, () => {
  console.log(`Appointment system running`);
  console.log(`  Registration / Doctor : http://localhost:${PORT}/`);
  console.log(`  Display screen        : http://localhost:${PORT}/display`);
});
