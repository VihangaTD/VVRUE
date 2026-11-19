/**
 * Test double for Cloudinary's upload, Admin, and destroy APIs, used only by
 * the Playwright suite. It checks request signatures exactly like Cloudinary
 * (SHA-1 of sorted params + API secret), so a broken signing flow fails e2e.
 *
 *   MOCK_CLOUDINARY_PORT=3199 MOCK_CLOUDINARY_SECRET=... node tests/e2e/mock-cloudinary.mjs
 */
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { Readable } from "node:stream";

const PORT = Number(process.env.MOCK_CLOUDINARY_PORT ?? 3199);
const API_KEY = process.env.MOCK_CLOUDINARY_KEY ?? "e2e-cloudinary-key";
const SECRET = process.env.MOCK_CLOUDINARY_SECRET ?? "e2e-cloudinary-secret";
const ORIGIN = `http://localhost:${PORT}`;

/** public_id -> { bytes: Buffer, format, resourceType, contentType, version } */
const store = new Map();

const FORMATS = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/avif": "avif",
  "image/gif": "gif",
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/quicktime": "mov",
};

function sign(params) {
  const payload = Object.keys(params)
    .filter((key) => params[key] !== "" && params[key] !== undefined)
    .sort()
    .map((key) => `${key}=${params[key]}`)
    .join("&");
  return createHash("sha1").update(`${payload}${SECRET}`).digest("hex");
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    ...headers,
  });
  res.end(typeof body === "string" ? body : JSON.stringify(body));
}

function verifySigned(fields, res) {
  const { signature, api_key: apiKey, file: _file, resource_type: _type, ...signed } = fields;
  if (apiKey !== API_KEY) return (send(res, 401, { error: { message: "Invalid API key" } }), false);
  if (signature !== sign(signed))
    return (send(res, 401, { error: { message: "Invalid Signature" } }), false);
  const age = Date.now() / 1000 - Number(signed.timestamp);
  if (!(age >= -60 && age < 3600))
    return (send(res, 400, { error: { message: "Stale request" } }), false);
  return true;
}

function resource(publicId, entry) {
  return {
    public_id: publicId,
    version: entry.version,
    format: entry.format,
    resource_type: entry.resourceType,
    bytes: entry.bytes.length,
    width: entry.resourceType === "image" ? 1200 : undefined,
    height: entry.resourceType === "image" ? 1500 : undefined,
    secure_url: `${ORIGIN}/media/${publicId}.${entry.format}`,
  };
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", ORIGIN);
  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, GET",
      "Access-Control-Allow-Headers": "*",
    });
    return res.end();
  }
  if (url.pathname === "/health") return send(res, 200, { ok: true, assets: store.size });

  const upload = /^\/v1_1\/[^/]+\/(image|video)\/upload$/.exec(url.pathname);
  if (upload && req.method === "POST") {
    const request = new Request(url, {
      method: "POST",
      headers: req.headers,
      body: Readable.toWeb(req),
      duplex: "half",
    });
    const form = await request.formData();
    const fields = Object.fromEntries(
      [...form.entries()].filter(([, value]) => typeof value === "string"),
    );
    if (!verifySigned(fields, res)) return;
    const file = form.get("file");
    if (!(file instanceof Blob)) return send(res, 400, { error: { message: "Missing file" } });
    const format = FORMATS[file.type];
    const allowed = String(fields.allowed_formats ?? "").split(",");
    if (!format || !allowed.includes(format))
      return send(res, 400, { error: { message: `Format ${file.type} not allowed` } });
    if (store.has(fields.public_id) && fields.overwrite === "false") {
      return send(res, 400, { error: { message: "Already exists" } });
    }
    const entry = {
      bytes: Buffer.from(await file.arrayBuffer()),
      format,
      resourceType: upload[1],
      contentType: file.type,
      version: Math.floor(Date.now() / 1000),
    };
    store.set(fields.public_id, entry);
    return send(res, 200, { ...resource(fields.public_id, entry), original_filename: file.name });
  }

  const lookup = /^\/v1_1\/[^/]+\/resources\/(image|video)\/upload\/(.+)$/.exec(url.pathname);
  if (lookup && req.method === "GET") {
    const expected = `Basic ${Buffer.from(`${API_KEY}:${SECRET}`).toString("base64")}`;
    if (req.headers.authorization !== expected)
      return send(res, 401, { error: { message: "Unauthorized" } });
    const publicId = decodeURIComponent(lookup[2]);
    const entry = store.get(publicId);
    return entry
      ? send(res, 200, resource(publicId, entry))
      : send(res, 404, { error: { message: "Not found" } });
  }

  const destroy = /^\/v1_1\/[^/]+\/(image|video)\/destroy$/.exec(url.pathname);
  if (destroy && req.method === "POST") {
    const body = new URLSearchParams(await new Response(Readable.toWeb(req)).text());
    const fields = Object.fromEntries(body.entries());
    if (!verifySigned(fields, res)) return;
    const existed = store.delete(fields.public_id);
    return send(res, 200, { result: existed ? "ok" : "not found" });
  }

  const media = /^\/media\/(.+)\.[a-z0-9]+$/.exec(url.pathname);
  if (media && req.method === "GET") {
    const entry = store.get(decodeURIComponent(media[1]));
    if (!entry) return send(res, 404, { error: { message: "Not found" } });
    res.writeHead(200, { "Content-Type": entry.contentType, "Access-Control-Allow-Origin": "*" });
    return res.end(entry.bytes);
  }

  send(res, 404, { error: { message: `No mock for ${req.method} ${url.pathname}` } });
});

server.listen(PORT, () => console.warn(`[mock-cloudinary] listening on ${ORIGIN}`));
