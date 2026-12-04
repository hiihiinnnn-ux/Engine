import { once } from "node:events";
import { resolve } from "node:path";
import next from "next";
import { createServer } from "../../engine/src/server";
import type { Config } from "../../../packages/configuration/src/index";
import { publicIngress } from "./public-ingress";

export async function startPublicRuntime(
  config: Config,
  dependencies?: Parameters<typeof createServer>[1],
) {
  const origin = new URL(config.DASHBOARD_URL);
  if (
    config.ENGINE_PUBLIC_URL !== origin.origin ||
    (config.NODE_ENV !== "test" && origin.protocol !== "https:")
  )
    throw new Error(
      "Public hosting requires one HTTPS dashboard and gateway origin",
    );

  const engine = await createServer(
    { ...config, TRUST_PROXY_HOPS: 0 },
    dependencies,
  );
  const dashboard = next({ dev: false, dir: resolve("apps/dashboard") });
  try {
    const internal = await engine.listen({ host: "127.0.0.1", port: 0 });
    process.env.ENGINE_INTERNAL_URL = internal;
    process.env.DASHBOARD_URL = origin.origin;
    process.env.ENGINE_PUBLIC_URL = origin.origin;
    process.env.DASHBOARD_PROXY_SECRET =
      config.DASHBOARD_PROXY_SECRET.toString("base64url");
    await dashboard.prepare();
    const nextHandler = dashboard.getRequestHandler();
    const front = publicIngress({
      origin,
      enginePort: Number(new URL(internal).port),
      trustedHops: config.TRUST_PROXY_HOPS,
      proxySecret: process.env.DASHBOARD_PROXY_SECRET,
      dashboard: (req, res) => {
        void nextHandler(req, res).catch(() => {
          console.error("Dashboard handler failed");
          if (res.headersSent) res.destroy();
          else res.writeHead(500, { "cache-control": "no-store" }).end();
        });
      },
    });
    const listening = once(front, "listening");
    front.listen(config.PORT, config.HOST);
    await listening;
    return {
      async close() {
        await new Promise<void>((finished, reject) =>
          front.close((failure) => (failure ? reject(failure) : finished())),
        );
        await Promise.all([dashboard.close(), engine.close()]);
      },
    };
  } catch (failure) {
    await Promise.allSettled([dashboard.close(), engine.close()]);
    throw failure;
  }
}
