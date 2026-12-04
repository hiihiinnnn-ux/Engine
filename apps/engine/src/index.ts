import { configuration } from "../../../packages/configuration/src/index";
import { db } from "../../../packages/database/src/index";
import { createServer } from "./server";

async function main() {
  const config = configuration();
  const app = await createServer(config);
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, () => {
      void app
        .close()
        .then(() => db.$disconnect())
        .catch(() => {
          process.exitCode = 1;
        });
    });
  }
  await app.listen({ port: config.PORT, host: config.HOST });
}
void main().catch(() => {
  console.error("Engine startup failed");
  process.exitCode = 1;
});
