import { after } from "next/server";

/**
 * Runs side work (alerts, provider cleanup) once the response has been sent,
 * kept alive by the platform until it finishes, so on serverless it is
 * neither cut off nor making the visitor wait. Outside a request (scripts,
 * tests, build) it starts right away instead. Never throws.
 */
export function afterResponse(task: () => Promise<unknown>) {
  const run = () =>
    task().catch(() => {
      // Each task logs its own failures; this only keeps them from escaping.
    });
  try {
    after(run);
  } catch {
    void run();
  }
}
