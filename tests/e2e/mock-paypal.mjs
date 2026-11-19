/**
 * Test double for the slice of PayPal's REST API the server uses (OAuth,
 * Orders v2, capture refunds, webhook verification), for the Playwright
 * suite only. It checks client credentials and bearer tokens, honours
 * PayPal-Request-Id idempotency, and refuses to capture an order the buyer
 * hasn't approved, like PayPal does.
 *
 * Test-only helpers (never part of PayPal's API):
 *   GET  /__test/orders/:id             a PayPal order as PayPal stores it
 *   POST /__test/orders/:id/approve     the buyer approves in PayPal (simulated)
 *
 * Webhook verification returns SUCCESS only for the transmission signature
 * "e2e-valid-signature" and the configured webhook id.
 */
import { randomBytes } from "node:crypto";
import { createServer } from "node:http";

const PORT = Number(process.env.MOCK_PAYPAL_PORT ?? 3197);
const CLIENT_ID = process.env.MOCK_PAYPAL_CLIENT_ID ?? "e2e-paypal-client";
const CLIENT_SECRET = process.env.MOCK_PAYPAL_CLIENT_SECRET ?? "e2e-paypal-secret";
const WEBHOOK_ID = process.env.MOCK_PAYPAL_WEBHOOK_ID ?? "e2e-paypal-webhook";
const VALID_SIGNATURE = process.env.MOCK_PAYPAL_VALID_SIGNATURE ?? "e2e-valid-signature";

const tokens = new Set();
/** id -> PayPal order */
const orders = new Map();
/** PayPal-Request-Id -> earlier response body */
const replies = new Map();
const id = (length = 17) => randomBytes(length).toString("hex").slice(0, length).toUpperCase();

function send(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

function error(res, status, name, issue, message = name) {
  send(res, status, {
    name,
    message,
    debug_id: id(12).toLowerCase(),
    details: issue ? [{ issue }] : [],
  });
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks).toString("utf8");
}

function authorized(req) {
  const header = req.headers.authorization ?? "";
  return header.startsWith("Bearer ") && tokens.has(header.slice(7));
}

/** Replays the first response for a repeated PayPal-Request-Id. */
function idempotent(req, res, produce) {
  const key = req.headers["paypal-request-id"];
  if (typeof key === "string" && replies.has(key)) {
    const earlier = replies.get(key);
    return send(res, earlier.status, earlier.body);
  }
  const { status, body } = produce();
  if (typeof key === "string" && status < 300) replies.set(key, { status, body });
  return send(res, status, body);
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://localhost:${PORT}`);
  const path = url.pathname;
  try {
    if (path === "/health") return send(res, 200, { ok: true });

    if (path.startsWith("/__test/")) {
      const lookup = /^\/__test\/orders\/([^/]+)$/.exec(path);
      if (req.method === "GET" && lookup) {
        const order = orders.get(lookup[1]);
        return order ? send(res, 200, order) : error(res, 404, "RESOURCE_NOT_FOUND");
      }
      const approve = /^\/__test\/orders\/([^/]+)\/approve$/.exec(path);
      if (req.method === "POST" && approve) {
        const order = orders.get(approve[1]);
        if (!order) return error(res, 404, "RESOURCE_NOT_FOUND");
        if (order.status !== "CREATED") return error(res, 422, "UNPROCESSABLE_ENTITY");
        order.status = "APPROVED";
        order.payer = { payer_id: id(13), email_address: "buyer@example.com" };
        return send(res, 200, order);
      }
      return error(res, 404, "NOT_FOUND");
    }

    if (req.method === "POST" && path === "/v1/oauth2/token") {
      const expected = `Basic ${Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString("base64")}`;
      if (req.headers.authorization !== expected) {
        return send(res, 401, { error: "invalid_client" });
      }
      const token = `A21AA${id(40)}`;
      tokens.add(token);
      return send(res, 200, { access_token: token, token_type: "Bearer", expires_in: 32400 });
    }

    if (!authorized(req)) return error(res, 401, "AUTHENTICATION_FAILURE");
    const raw = req.method === "POST" ? await readBody(req) : "";
    const body = raw ? JSON.parse(raw) : {};

    if (req.method === "POST" && path === "/v1/notifications/verify-webhook-signature") {
      // The event must arrive intact (spliced in as raw JSON, not re-serialized).
      const ok =
        body.transmission_sig === VALID_SIGNATURE &&
        body.webhook_id === WEBHOOK_ID &&
        typeof body.webhook_event?.id === "string";
      return send(res, 200, { verification_status: ok ? "SUCCESS" : "FAILURE" });
    }

    if (req.method === "POST" && path === "/v2/checkout/orders") {
      return idempotent(req, res, () => {
        const unit = body.purchase_units?.[0];
        if (body.intent !== "CAPTURE" || !unit?.amount?.value || !unit.amount.currency_code) {
          return {
            status: 422,
            body: {
              name: "UNPROCESSABLE_ENTITY",
              details: [{ issue: "MISSING_REQUIRED_PARAMETER" }],
            },
          };
        }
        const order = {
          id: id(),
          intent: "CAPTURE",
          status: "CREATED",
          purchase_units: [{ ...unit }],
          create_time: new Date().toISOString(),
          experience: body.payment_source?.paypal?.experience_context ?? null,
        };
        orders.set(order.id, order);
        return { status: 201, body: order };
      });
    }

    const orderMatch = /^\/v2\/checkout\/orders\/([^/]+)(\/capture)?$/.exec(path);
    if (orderMatch) {
      const order = orders.get(orderMatch[1]);
      if (!order) return error(res, 404, "RESOURCE_NOT_FOUND", "INVALID_RESOURCE_ID");
      if (req.method === "GET" && !orderMatch[2]) return send(res, 200, order);
      if (req.method === "POST" && orderMatch[2]) {
        return idempotent(req, res, () => {
          if (order.status === "COMPLETED") {
            return {
              status: 422,
              body: {
                name: "UNPROCESSABLE_ENTITY",
                details: [{ issue: "ORDER_ALREADY_CAPTURED" }],
              },
            };
          }
          if (order.status !== "APPROVED") {
            return {
              status: 422,
              body: { name: "UNPROCESSABLE_ENTITY", details: [{ issue: "ORDER_NOT_APPROVED" }] },
            };
          }
          const unit = order.purchase_units[0];
          order.status = "COMPLETED";
          unit.payments = {
            captures: [
              {
                id: id(),
                status: "COMPLETED",
                amount: { currency_code: unit.amount.currency_code, value: unit.amount.value },
                custom_id: unit.custom_id,
                supplementary_data: { related_ids: { order_id: order.id } },
              },
            ],
          };
          return { status: 201, body: order };
        });
      }
    }

    const refundMatch = /^\/v2\/payments\/captures\/([^/]+)\/refund$/.exec(path);
    if (req.method === "POST" && refundMatch) {
      return idempotent(req, res, () => {
        const capture = [...orders.values()]
          .flatMap((order) => order.purchase_units[0]?.payments?.captures ?? [])
          .find((entry) => entry.id === refundMatch[1]);
        if (!capture) {
          return { status: 404, body: { name: "RESOURCE_NOT_FOUND", details: [] } };
        }
        return {
          status: 201,
          body: {
            id: id(),
            status: "COMPLETED",
            amount: body.amount ?? capture.amount,
            custom_id: body.custom_id,
            links: [{ rel: "up", href: `/v2/payments/captures/${capture.id}` }],
          },
        };
      });
    }

    return error(res, 404, "NOT_FOUND");
  } catch (caught) {
    console.error("[mock-paypal]", caught);
    return error(res, 500, "INTERNAL_SERVER_ERROR");
  }
});

server.listen(PORT, () => console.warn(`[mock-paypal] listening on http://localhost:${PORT}`));
