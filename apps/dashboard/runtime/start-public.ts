import { configuration } from "../../../packages/configuration/src/index";
import { db } from "../../../packages/database/src/index";
import { startPublicRuntime } from "./public-runtime";

async function main() {
  const origin = process.env.DASHBOARD_URL || process.env.RENDER_EXTERNAL_URL;
  if (!origin) throw new Error("Configure the public dashboard origin");
  const config = configuration({
    ...process.env,
    NODE_ENV: "production",
    APP_ENVIRONMENT: "production",
    DASHBOARD_URL: origin,
    ENGINE_PUBLIC_URL: process.env.ENGINE_PUBLIC_URL || origin,
  });
  const runtime = await startPublicRuntime(config);
  for (const signal of ["SIGTERM", "SIGINT"] as const) {
    process.once(signal, () => {
      void runtime
        .close()
        .then(() => db.$disconnect())
        .catch(() => {
          process.exitCode = 1;
        });
    });
  }
  console.log("Public Alsaf AI Engine is listening");
}
void main().catch(() => {
  console.error("Public Engine startup failed");
  process.exitCode = 1;
});
