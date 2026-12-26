import { createServer } from "node:http";
import { once } from "node:events";
import { afterEach, expect, it, vi } from "vitest";
import Fastify from "fastify";

vi.mock("../../packages/configuration/src/index", () => ({
  configuration: vi.fn(() => ({})),
}));
vi.mock("../../apps/engine/src/server", () => ({ createServer: vi.fn() }));
import { createServer as engine } from "../../apps/engine/src/server";

afterEach(() => vi.resetModules());

it("returns 503 when startup fails, then retries without leaking configuration", async () => {
  const app = Fastify();
  app.get("/health/live", () => ({ status: "ok" }));
  vi.mocked(engine)
    .mockRejectedValueOnce(new Error("private configuration value"))
    .mockResolvedValue(app);
  const { default: handler } = await import("../../api/engine");
  const server = createServer((req, res) => void handler(req, res));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const port = (server.address() as { port: number }).port;
  try {
    const first = await fetch(`http://127.0.0.1:${port}/health/live`);
    expect(first.status).toBe(503);
    expect(await first.text()).not.toContain("private");
    const second = await fetch(`http://127.0.0.1:${port}/health/live`);
    expect(second.status).toBe(200);
    expect(await second.json()).toEqual({ status: "ok" });
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await app.close();
  }
});
