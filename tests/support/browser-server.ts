import { configuration } from "../../packages/configuration/src/index";
import { startPublicRuntime } from "../../apps/dashboard/runtime/public-runtime";
import {
  fakeApps,
  fakeProvider,
  resetFixture,
  testEnvironment,
} from "./fixture";

async function run() {
  const config = configuration(
    testEnvironment({
      PORT: "4310",
      DASHBOARD_PROXY_SECRET: process.env.DASHBOARD_PROXY_SECRET,
      DASHBOARD_URL: process.env.DASHBOARD_URL,
      ENGINE_PUBLIC_URL: process.env.ENGINE_PUBLIC_URL,
    }),
  );
  const { db } = await resetFixture();
  const provider = fakeProvider();
  const app = await startPublicRuntime(config, {
    provider,
    loadApps: async () => ({
      mini_apps: [
        ...fakeApps,
        { ...fakeApps[0], id: "text-only", name: "<b>Text only</b>" },
      ],
    }),
  });
  for (const signal of ["SIGINT", "SIGTERM"] as const)
    process.once(signal, () => {
      void app.close().then(() => db.$disconnect());
    });
}
void run().catch(() => {
  console.error("Fixture server failed");
  process.exitCode = 1;
});
