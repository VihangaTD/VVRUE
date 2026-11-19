/**
 * Test double for the slice of Resend's API the server uses (send email,
 * list domains), for the Playwright suite only. It checks the API key,
 * honours Idempotency-Key like Resend (same key → same email, no resend),
 * and keeps sent emails in memory for tests to inspect.
 *
 * Test-only helpers (never part of Resend's API):
 *   GET  /__test/emails?to=…          emails sent to an address (newest last)
 *   POST /__test/fail                 make the next matching sends fail:
 *                                     {"count":1,"name":"validation_error","statusCode":422,"match":"text in subject"}
 */
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";

const PORT = Number(process.env.MOCK_RESEND_PORT ?? 3196);
const API_KEY = process.env.MOCK_RESEND_API_KEY ?? "re_e2e_test";
const DOMAIN = process.env.MOCK_RESEND_DOMAIN ?? "vv-e2e.test";

/** Sent emails, in order. */
const emails = [];
/** Idempotency-Key → email id. */
const byKey = new Map();
let failures = [];

function send(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks).toString("utf8");
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://localhost:${PORT}`);
  const path = url.pathname;
  try {
    if (path === "/health") return send(res, 200, { ok: true });

    if (path === "/__test/emails" && req.method === "GET") {
      const to = url.searchParams.get("to")?.toLowerCase();
      return send(res, 200, {
        data: emails.filter((email) => !to || email.to.some((value) => value.toLowerCase() === to)),
      });
    }
    if (path === "/__test/fail" && req.method === "POST") {
      const body = JSON.parse((await readBody(req)) || "{}");
      failures.push(
        ...Array.from({ length: Number(body.count ?? 1) }, () => ({
          name: body.name ?? "validation_error",
          statusCode: Number(body.statusCode ?? 422),
          match: typeof body.match === "string" ? body.match : null,
        })),
      );
      return send(res, 200, { ok: true });
    }

    if (req.headers.authorization !== `Bearer ${API_KEY}`) {
      return send(res, 401, {
        name: "missing_api_key",
        message: "Missing API key",
        statusCode: 401,
      });
    }

    if (path === "/emails" && req.method === "POST") {
      const body = JSON.parse(await readBody(req));
      const key = req.headers["idempotency-key"];
      if (typeof key === "string" && byKey.has(key)) return send(res, 200, { id: byKey.get(key) });
      // Failures only hit the emails they target (other tests send in parallel).
      const index = failures.findIndex(
        (entry) => !entry.match || String(body.subject).includes(entry.match),
      );
      const failure = index >= 0 ? failures.splice(index, 1)[0] : null;
      if (failure) {
        return send(res, failure.statusCode, {
          name: failure.name,
          message: `Mock failure: ${failure.name}`,
          statusCode: failure.statusCode,
        });
      }
      if (!body.from || !body.to || !body.subject || !(body.html || body.text)) {
        return send(res, 422, {
          name: "missing_required_field",
          message: "from, to, subject and html/text are required",
          statusCode: 422,
        });
      }
      const fromDomain = String(body.from).match(/@([^>\s]+)/)?.[1];
      if (fromDomain !== DOMAIN) {
        return send(res, 403, {
          name: "validation_error",
          message: `The ${fromDomain} domain is not verified.`,
          statusCode: 403,
        });
      }
      const id = randomUUID();
      emails.push({
        id,
        from: body.from,
        to: Array.isArray(body.to) ? body.to : [body.to],
        subject: body.subject,
        html: body.html ?? "",
        text: body.text ?? "",
        reply_to: body.reply_to ?? null,
        idempotencyKey: key ?? null,
        created_at: new Date().toISOString(),
      });
      if (typeof key === "string") byKey.set(key, id);
      return send(res, 200, { id });
    }

    if (path === "/domains" && req.method === "GET") {
      return send(res, 200, {
        object: "list",
        has_more: false,
        data: [
          {
            id: "d_e2e",
            name: DOMAIN,
            status: "verified",
            region: "us-east-1",
            created_at: new Date().toISOString(),
            capabilities: { sending: "enabled", receiving: "disabled" },
          },
        ],
      });
    }

    return send(res, 404, { name: "not_found", message: "Not found", statusCode: 404 });
  } catch (caught) {
    console.error("[mock-resend]", caught);
    return send(res, 500, { name: "application_error", message: "Mock error", statusCode: 500 });
  }
});

server.listen(PORT, () => console.warn(`[mock-resend] listening on http://localhost:${PORT}`));
