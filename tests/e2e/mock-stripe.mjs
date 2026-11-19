/**
 * Test double for the slice of Stripe's API the server uses (Checkout
 * Sessions in "elements" mode, coupons, refunds), for the Playwright suite
 * only. It parses the SDK's form-encoded requests, checks the secret key,
 * and computes session totals from the line items it was sent, so a server
 * that sends wrong amounts fails the tests.
 *
 * Test-only helpers (never part of Stripe's API):
 *   GET  /__test/sessions?email=…      latest session for a customer email
 *   POST /__test/sessions/:id/pay      mark a session paid (as if the shopper paid)
 */
import { randomBytes } from "node:crypto";
import { createServer } from "node:http";

const PORT = Number(process.env.MOCK_STRIPE_PORT ?? 3198);
const SECRET_KEY = process.env.MOCK_STRIPE_SECRET_KEY ?? "sk_test_e2e";

/** id -> session */
const sessions = new Map();
const coupons = new Map();
const id = (prefix) => `${prefix}_test_${randomBytes(12).toString("hex")}`;

/** Parses Stripe's bracket notation (line_items[0][price_data][unit_amount]=…). */
function parseForm(body) {
  const result = {};
  for (const [rawKey, value] of new URLSearchParams(body)) {
    const keys = rawKey.replace(/\]/g, "").split("[");
    let target = result;
    keys.forEach((key, index) => {
      const last = index === keys.length - 1;
      const nextIsIndex = !last && /^\d+$/.test(keys[index + 1]);
      if (last) target[key] = value;
      else target = target[key] ??= nextIsIndex ? [] : {};
    });
  }
  return result;
}

function send(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

function error(res, status, message) {
  send(res, status, { error: { type: "invalid_request_error", message } });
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

    if (path.startsWith("/__test/")) {
      if (req.method === "GET" && path === "/__test/sessions") {
        const email = url.searchParams.get("email");
        const match = [...sessions.values()]
          .filter((session) => session.customer_email === email)
          .at(-1);
        return match ? send(res, 200, match) : error(res, 404, "No session");
      }
      const pay = /^\/__test\/sessions\/([^/]+)\/pay$/.exec(path);
      if (req.method === "POST" && pay) {
        const session = sessions.get(pay[1]);
        if (!session) return error(res, 404, "No such session");
        if (session.status !== "open") return error(res, 400, `Session is ${session.status}`);
        Object.assign(session, {
          status: "complete",
          payment_status: "paid",
          payment_intent: id("pi"),
        });
        return send(res, 200, session);
      }
      return error(res, 404, "Unknown test route");
    }

    if (req.headers.authorization !== `Bearer ${SECRET_KEY}`) {
      return send(res, 401, {
        error: { type: "authentication_error", message: "Invalid API key" },
      });
    }
    const body = req.method === "POST" ? parseForm(await readBody(req)) : {};

    if (req.method === "POST" && path === "/v1/coupons") {
      const coupon = {
        id: id("co"),
        object: "coupon",
        ...body,
        amount_off: Number(body.amount_off),
      };
      coupons.set(coupon.id, coupon);
      return send(res, 200, coupon);
    }

    if (req.method === "POST" && path === "/v1/checkout/sessions") {
      if (body.ui_mode !== "elements") return error(res, 400, "Expected ui_mode=elements");
      const lines = body.line_items ?? [];
      const subtotal = lines.reduce(
        (sum, line) => sum + Number(line.price_data.unit_amount) * Number(line.quantity),
        0,
      );
      const discount = (body.discounts ?? []).reduce(
        (sum, entry) => sum + (coupons.get(entry.coupon)?.amount_off ?? 0),
        0,
      );
      const sessionId = id("cs");
      const session = {
        id: sessionId,
        object: "checkout.session",
        ui_mode: "elements",
        mode: "payment",
        client_secret: `${sessionId}_secret_${randomBytes(8).toString("hex")}`,
        status: "open",
        payment_status: "unpaid",
        amount_subtotal: subtotal,
        amount_total: subtotal - discount,
        currency: lines[0]?.price_data.currency ?? "usd",
        customer_email: body.customer_email ?? null,
        client_reference_id: body.client_reference_id ?? null,
        metadata: body.metadata ?? {},
        payment_intent: null,
        payment_method_types: body.allowed_payment_method_types ?? ["card"],
        return_url: body.return_url ?? null,
        expires_at: Number(body.expires_at ?? 0),
        url: null,
      };
      sessions.set(sessionId, session);
      return send(res, 200, session);
    }

    const expire = /^\/v1\/checkout\/sessions\/([^/]+)\/expire$/.exec(path);
    if (req.method === "POST" && expire) {
      const session = sessions.get(expire[1]);
      if (!session) return error(res, 404, "No such checkout.session");
      if (session.status !== "open") return error(res, 400, `Session is ${session.status}`);
      session.status = "expired";
      return send(res, 200, session);
    }

    const retrieve = /^\/v1\/checkout\/sessions\/([^/]+)$/.exec(path);
    if (req.method === "GET" && retrieve) {
      const session = sessions.get(retrieve[1]);
      return session ? send(res, 200, session) : error(res, 404, "No such checkout.session");
    }

    if (req.method === "POST" && path === "/v1/refunds") {
      return send(res, 200, {
        id: id("re"),
        object: "refund",
        status: "succeeded",
        amount: Number(body.amount),
        payment_intent: body.payment_intent,
        metadata: body.metadata ?? {},
      });
    }

    return error(res, 404, `Unrecognized request URL (${req.method} ${path})`);
  } catch (caught) {
    console.error("[mock-stripe]", caught);
    return error(res, 500, "Mock error");
  }
});

server.listen(PORT, () => console.warn(`[mock-stripe] listening on http://localhost:${PORT}`));
