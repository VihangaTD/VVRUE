import { adminRoute } from "@/lib/auth/admin-route";
import { isTemplateKey, renderPreview } from "@/lib/email/render";

/** Renders an email template with fixed sample data, for design review in the admin. */
export const GET = adminRoute(async (request) => {
  const key = new URL(request.url).searchParams.get("template") ?? "";
  if (!isTemplateKey(key)) return Response.json({ error: "Unknown template" }, { status: 404 });
  const email = await renderPreview(key);
  return new Response(email.html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      // Static email HTML only: no scripts, no forms, isolated origin.
      "Content-Security-Policy":
        "sandbox; default-src 'none'; img-src https: data:; style-src 'unsafe-inline'",
    },
  });
});
