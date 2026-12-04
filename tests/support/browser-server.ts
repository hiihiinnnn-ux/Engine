import { configuration } from "../../packages/configuration/src/index";
import { createServer } from "../../apps/engine/src/server";
import { settleBatch } from "../../apps/worker/src/settle";
import {
  fakeApps,
  fakeProvider,
  resetFixture,
  testEnvironment,
} from "./fixture";

async function run() {
  const config = configuration(
    testEnvironment({
      DASHBOARD_PROXY_SECRET: process.env.DASHBOARD_PROXY_SECRET,
      DASHBOARD_URL: process.env.DASHBOARD_URL,
      ENGINE_PUBLIC_URL: process.env.ENGINE_PUBLIC_URL,
    }),
  );
  const { db } = await resetFixture();
  const provider = fakeProvider();
  const app = await createServer(config, {
    provider,
    loadApps: async () => ({
      mini_apps: [
        ...fakeApps,
        { ...fakeApps[0], id: "text-only", name: "<b>Text only</b>" },
      ],
    }),
  });
  const tick = setInterval(() => {
    void settleBatch(provider)
      .then(() =>
        db.engineSettings.upsert({
          where: { id: 1 },
          create: { workerHeartbeat: new Date() },
          update: { workerHeartbeat: new Date() },
        }),
      )
      .catch(() => {
        process.exitCode = 1;
      });
  }, 1_000);
  for (const signal of ["SIGINT", "SIGTERM"] as const)
    process.once(signal, () => {
      clearInterval(tick);
      void app.close().then(() => db.$disconnect());
    });
  await app.listen({ host: "127.0.0.1", port: 4311 });
}
void run().catch(() => {
  console.error("Fixture server failed");
  process.exitCode = 1;
});
