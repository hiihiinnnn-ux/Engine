import { setTimeout } from "node:timers/promises";
import { openRouter } from "../../../packages/ai-provider/src/index";
import { configuration } from "../../../packages/configuration/src/index";
import { db } from "../../../packages/database/src/index";
import { settleBatch } from "./settle";

const stop = new AbortController();
const provider = openRouter(configuration());
for (const signal of ["SIGTERM", "SIGINT"] as const)
  process.once(signal, () => stop.abort());
async function run() {
  while (!stop.signal.aborted) {
    try {
      await settleBatch(provider);
      const workerHeartbeat = new Date();
      await db.engineSettings.upsert({
        where: { id: 1 },
        update: { workerHeartbeat },
        create: { workerHeartbeat },
      });
    } catch {
      console.error(
        JSON.stringify({ level: "error", event: "usage_worker_poll_failed" }),
      );
    }
    await setTimeout(1_000, undefined, { signal: stop.signal }).catch(
      () => undefined,
    );
  }
  await provider.close();
  await db.$disconnect();
}
void run();
