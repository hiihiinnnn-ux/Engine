import { once } from "node:events";
import { createServer, request, type Server } from "node:http";
import { randomBytes } from "node:crypto";
import { afterEach, expect, it } from "vitest";
import { chatBodyLimit } from "../../packages/contracts/src/service-limits";
import {
  clientAddress,
  publicIngress,
} from "../../apps/dashboard/runtime/public-ingress";
import {
  ingressAddressHeader,
  ingressSignatureHeader,
  verifiedClientAddress,
} from "../../apps/dashboard/src/client-address";

const listeners: Server[] = [];
async function listen(server: Server) {
  const started = once(server, "listening");
  server.listen(0, "127.0.0.1");
  await started;
  listeners.unshift(server);
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("Expected TCP listener");
  return address.port;
}
afterEach(async () => {
  for (const server of listeners.splice(0)) {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

it("limits declared and chunked chat bodies and forwards the capabilities route", async () => {
  const reached: string[] = [];
  const enginePort = await listen(
    createServer((input, output) => {
      reached.push(input.url ?? "");
      input.resume();
      input.on("end", () => output.end("accepted"));
    }),
  );
  const origin = new URL("http://127.0.0.1");
  const port = await listen(
    publicIngress({
      origin,
      enginePort,
      trustedHops: 0,
      proxySecret: randomBytes(32).toString("base64url"),
      dashboard: (_, res) => res.end("dashboard"),
    }),
  );
  origin.port = String(port);
  async function upload(headers: Record<string, string>, body: Buffer) {
    return new Promise<number | undefined>((resolve, reject) => {
      const outbound = request(
        new URL("/v1/chat/completions", origin),
        {
          method: "POST",
          headers,
          signal: AbortSignal.timeout(5000),
        },
        (res) => {
          res.resume();
          resolve(res.statusCode);
        },
      );
      outbound.once("error", reject);
      outbound.end(body);
    });
  }
  const big = Buffer.alloc(chatBodyLimit + 1, 0x20);
  expect(await upload({ "content-length": String(big.length) }, big)).toBe(413);
  expect(
    await upload(
      { "content-encoding": "gzip", "content-length": "2" },
      Buffer.alloc(2),
    ),
  ).toBe(415);
  expect(reached).toEqual([]);
  expect(await upload({ "transfer-encoding": "chunked" }, big)).toBe(413);
  expect(await (await fetch(new URL("/v1/capabilities", origin))).text()).toBe(
    "accepted",
  );
  expect(reached).toEqual(["/v1/chat/completions", "/v1/capabilities"]);
});

async function fixture() {
  let finish = () => {};
  const enginePort = await listen(
    createServer((request, response) => {
      if (request.url === "/openapi.json") {
        response.setHeader("content-type", "application/json");
        response.end('{"openapi":"3.1.0"}');
        return;
      }
      response.writeHead(200, {
        "content-type": "text/event-stream",
        "cache-control": "no-store, no-transform",
      });
      response.write("data: first\n\n");
      finish = () => response.end("data: [DONE]\n\n");
    }),
  );
  const proxySecret = randomBytes(32).toString("base64url");
  const origin = new URL("http://127.0.0.1");
  const port = await listen(
    publicIngress({
      origin,
      enginePort,
      proxySecret,
      trustedHops: 1,
      dashboard: (request, response) => {
        const input = new Headers();
        for (const name of [ingressAddressHeader, ingressSignatureHeader]) {
          const value = request.headers[name];
          if (typeof value === "string") input.set(name, value);
        }
        response.end(verifiedClientAddress(input, proxySecret) ?? "unverified");
      },
    }),
  );
  origin.port = String(port);
  async function get(path: string, headers: Record<string, string> = {}) {
    return fetch(new URL(path, origin), {
      headers,
      signal: AbortSignal.timeout(5_000),
    });
  }
  function mismatchedHost() {
    return new Promise<number | undefined>((resolve, reject) => {
      const outgoing = request(
        origin,
        {
          headers: { host: "wrong.example.invalid" },
          signal: AbortSignal.timeout(5_000),
        },
        (response) => {
          response.resume();
          resolve(response.statusCode);
        },
      );
      outgoing.once("error", reject);
      outgoing.end();
    });
  }
  return { get, mismatchedHost, finish: () => finish() };
}

it("forwards SSE incrementally through the HTTP ingress", async () => {
  const front = await fixture();
  const result = await front.get("/v1/chat/completions");
  expect(result.headers.get("content-type")).toBe("text/event-stream");
  const reader = result.body!.getReader();
  expect(new TextDecoder().decode((await reader.read()).value)).toBe(
    "data: first\n\n",
  );
  front.finish();
  expect(new TextDecoder().decode((await reader.read()).value)).toBe(
    "data: [DONE]\n\n",
  );
  expect((await reader.read()).done).toBe(true);
});

it("publishes OpenAPI while keeping Fastify control routes off the public ingress", async () => {
  const front = await fixture();
  expect((await front.get("/openapi.json")).status).toBe(200);
  expect((await front.get("/control/settings")).status).toBe(404);
  expect((await front.get("/v1/unused")).status).toBe(404);
  expect(await front.mismatchedHost()).toBe(421);
});

it("replaces ingress headers with the address from the trusted proxy hop", async () => {
  const front = await fixture();
  const response = await front.get("/", {
    "x-forwarded-for": "192.0.2.6, 198.51.100.9",
    [ingressAddressHeader]: "192.0.2.7",
    [ingressSignatureHeader]: "invalid",
  });
  expect(await response.text()).toBe("198.51.100.9");
  expect(clientAddress("127.0.0.1", "192.0.2.6", 0)).toBe("127.0.0.1");
  expect(clientAddress("127.0.0.1", "invalid", 1)).toBe("127.0.0.1");
});
