import { redirect } from "next/navigation";

import { ADMIN_HOME } from "@/lib/auth/redirect";

/** /admin itself has no content; the dashboard checks the session. */
export default function AdminIndexPage() {
  redirect(ADMIN_HOME);
}
