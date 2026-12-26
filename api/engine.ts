import type { IncomingMessage, ServerResponse } from "node:http";
import { configuration } from "../packages/configuration/src/index";
import { createServer } from "../apps/engine/src/server";

let runtime: ReturnType<typeof createServer> | undefined;

async function ready() {
  const app = await createServer(configuration());
  await app.ready();
  return app;
}

export default async function handler(
  request: IncomingMessage,
  response: ServerResponse,
) {
  let app: Awaited<ReturnType<typeof createServer>>;
  try {
    runtime ??= ready().catch((error: unknown) => {
      runtime = undefined;
      throw error;
    });
    app = await runtime;
  } catch {
    response.writeHead(503, {
      "content-type": "application/json",
      "cache-control": "no-store",
      "retry-after": "30",
    });
    response.end(JSON.stringify({ error: { code: "SERVICE_UNAVAILABLE" } }));
    return;
  }
  // Keep the original Node streams for SSE and disconnect cancellation.
  app.routing(request, response);
}
