import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

const names = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" })
  .split("\0")
  .filter(Boolean);
const secrets =
  /^(?:ALSAF_ENGINE_SECRET|OPENROUTER_API_KEY|[A-Z_]+_SECRET|BOOTSTRAP_ADMIN_PASSWORD)\s*=\s*(.+)$/gm;
const local = [".env", ".env.local", "apps/dashboard/.env.local"]
  .filter((name) => existsSync(name))
  .flatMap((name) =>
    Array.from(readFileSync(name, "utf8").matchAll(secrets), (match) =>
      match[1].trim().replace(/^['"]|['"]$/g, ""),
    ),
  )
  .filter((value) => value.length >= 12);
const leaked =
  /(?:alsaf_live_[A-Za-z0-9_-]{43}|sk-or-v1-[0-9a-f]{64}|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----)/i;
const failures = [];
for (const path of names) {
  if (/^(?:.*\/)?\.env(?:\..*)?$/.test(path) && path !== ".env.example") {
    failures.push(path);
    continue;
  }
  if (/\.(?:ttf|png|svg|woff2)$/.test(path)) continue;
  const source = execFileSync("git", ["show", ":" + path], {
    encoding: "utf8",
  });
  if (
    local.some((secret) => source.includes(secret)) ||
    leaked.test(source) ||
    (path === ".env.example" &&
      source
        .split(/\r?\n/)
        .some(
          (line) => line && !line.startsWith("#") && !/^[A-Z_]+=$/.test(line),
        ))
  )
    failures.push(path);
}
if (failures.length) {
  console.error("Credential scan flagged these paths:", failures.join(", "));
  process.exitCode = 1;
} else
  console.log("Credential scan passed for " + names.length + " tracked files.");
