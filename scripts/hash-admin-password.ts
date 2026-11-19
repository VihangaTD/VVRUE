/**
 * Generates ADMIN_PASSWORD_HASH (Argon2id) from a password typed locally.
 * The password is read without echo, never written anywhere, and never
 * leaves this machine.
 *
 *   pnpm admin:hash-password                 # interactive, asks twice
 *   pnpm admin:hash-password --with-secret   # also prints a fresh AUTH_SECRET
 *   printf '%s' "$PASSWORD" | pnpm admin:hash-password --stdin   # scripted
 */
import { randomBytes } from "node:crypto";

import { checkPasswordPolicy, hashAdminPassword, verifyAdminPassword } from "../lib/auth/password";

const args = new Set(process.argv.slice(2));

/** Reads one line from a TTY without echoing it. */
function promptHidden(question: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const { stdin, stderr } = process;
    stderr.write(question);
    let value = "";
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    const onData = (chunk: string) => {
      for (const char of chunk) {
        if (char === "\r" || char === "\n") {
          cleanup();
          stderr.write("\n");
          resolve(value);
          return;
        }
        if (char === "\u0003") {
          cleanup();
          stderr.write("\n");
          reject(new Error("Cancelled."));
          return;
        }
        if (char === "\u007f" || char === "\b") value = value.slice(0, -1);
        else if (char >= " ") value += char;
      }
    };
    const cleanup = () => {
      stdin.off("data", onData);
      stdin.setRawMode(false);
      stdin.pause();
    };
    stdin.on("data", onData);
  });
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(Buffer.from(chunk as Buffer));
  // Drop a single trailing newline from `echo`/files, keep everything else.
  return Buffer.concat(chunks)
    .toString("utf8")
    .replace(/\r?\n$/, "");
}

async function readPassword(): Promise<string> {
  if (args.has("--stdin")) return readStdin();
  if (!process.stdin.isTTY) {
    throw new Error("No terminal detected. Run interactively, or pipe the password with --stdin.");
  }
  const password = await promptHidden("New admin password: ");
  const problems = checkPasswordPolicy(password);
  if (problems.length > 0) throw new Error(problems.join(" "));
  const confirm = await promptHidden("Repeat password: ");
  if (confirm !== password) throw new Error("Passwords don't match.");
  return password;
}

async function main() {
  const password = await readPassword();
  const problems = checkPasswordPolicy(password);
  if (problems.length > 0) throw new Error(problems.join(" "));

  const hash = await hashAdminPassword(password);
  if (!(await verifyAdminPassword(hash, password)))
    throw new Error("Self-check failed; hash not produced.");

  const escaped = hash.replace(/\$/g, "\\$");
  const out = process.stdout;
  out.write("\n# .env / .env.local (each $ is escaped for the Next.js .env loader):\n");
  out.write(`ADMIN_PASSWORD_HASH=${escaped}\n`);
  if (args.has("--with-secret")) {
    out.write(`AUTH_SECRET=${randomBytes(32).toString("base64url")}\n`);
  }
  out.write("\n# Hosting dashboards (Vercel, Docker env, etc.), paste the raw value:\n");
  out.write(`# ${hash}\n`);
  out.write(
    "\n# Changing ADMIN_PASSWORD_HASH (or AUTH_SECRET / ADMIN_SESSION_VERSION) signs out every admin session.\n",
  );
}

main().catch((error: unknown) => {
  process.stderr.write(`\n${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
