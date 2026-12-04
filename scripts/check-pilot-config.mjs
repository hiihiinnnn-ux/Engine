import { readFileSync, readdirSync } from "node:fs";

const render = readFileSync("render.yaml", "utf8")
  .split(/\r?\n/)
  .map((line) => line.trim())
  .filter((line) => line && !line.startsWith("#"))
  .join("\n");
const vercel = JSON.parse(readFileSync("apps/dashboard/vercel.json", "utf8"));
const workflows = readdirSync(".github/workflows");
if (
  render !== "services: []" ||
  vercel.git?.deploymentEnabled !== false ||
  workflows.length !== 1 ||
  workflows[0] !== "ci.yml"
) {
  throw new Error(
    "The zero-cost pilot requires an empty Render Blueprint, disabled Vercel Git deployments, and verification-only GitHub Actions.",
  );
}
console.log("Zero-cost pilot deployment configuration verified.");
