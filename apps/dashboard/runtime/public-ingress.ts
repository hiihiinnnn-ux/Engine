import {
  createServer,
  request as httpRequest,
  type IncomingHttpHeaders,
  type RequestListener,
  type ServerResponse,
} from "node:http";
import { isIP } from "node:net";
import {
  ingressAddressHeader,
  ingressSignatureHeader,
  signClientAddress,
} from "../src/client-address";

const apiPaths = new Set([
  "/health/live",
  "/health/ready",
  "/openapi.json",
  "/v1/chat/completions",
]);
const hopByHop = [
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
];

function forwardedHeaders(source: IncomingHttpHeaders) {
  const headers = { ...source };
  const nominated =
    source.connection
      ?.toLowerCase()
      .split(",")
      .map((value) => value.trim()) ?? [];
  for (const header of [...hopByHop, ...nominated]) delete headers[header];
  return headers;
}

export function clientAddress(
  remote: string | undefined,
  forwarded: string | undefined,
  trustedHops: number,
) {
  const chain = forwarded?.split(",") ?? [];
  const candidate =
    trustedHops > 0 ? chain.at(-trustedHops)?.trim() : undefined;
  if (candidate && isIP(candidate)) return candidate;
  return remote && isIP(remote) ? remote : undefined;
}

function error(response: ServerResponse, status: number, code: string) {
  if (response.headersSent) {
    response.destroy();
    return;
  }
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  });
  response.end(JSON.stringify({ error: { code } }));
}

export function publicIngress(options: {
  origin: URL;
  enginePort: number;
  trustedHops: number;
  proxySecret: string;
  dashboard: RequestListener;
}) {
  const { origin, enginePort, trustedHops, proxySecret, dashboard } = options;
  return createServer(
    { requestTimeout: 20_000, headersTimeout: 15_000 },
    (incoming, response) => {
      const target = incoming.url ?? "";
      if (
        !target.startsWith("/") ||
        target.startsWith("//") ||
        target.includes("\\")
      )
        return error(response, 400, "INVALID_REQUEST");
      const path = target.split("?", 1)[0];
      if (
        path !== "/health/live" &&
        incoming.headers.host?.toLowerCase() !== origin.host.toLowerCase()
      )
        return error(response, 421, "MISDIRECTED_REQUEST");

      if (apiPaths.has(path)) {
        const headers = forwardedHeaders(incoming.headers);
        for (const name of Object.keys(headers)) {
          if (
            name.startsWith("x-alsaf-") ||
            name.startsWith("x-forwarded-") ||
            name === "cookie"
          )
            delete headers[name];
        }
        headers.host = "127.0.0.1:" + enginePort;
        const upstream = httpRequest(
          {
            hostname: "127.0.0.1",
            port: enginePort,
            path: target,
            method: incoming.method,
            headers,
          },
          (result) => {
            response.writeHead(
              result.statusCode ?? 502,
              forwardedHeaders(result.headers),
            );
            result.once("error", () => response.destroy());
            response.on("close", () => {
              if (!response.writableFinished) result.destroy();
            });
            result.pipe(response);
          },
        );
        upstream.on("error", () => error(response, 502, "SERVICE_UNAVAILABLE"));
        incoming.on("error", () => upstream.destroy());
        response.on("close", () => {
          if (!response.writableFinished) upstream.destroy();
        });
        incoming.pipe(upstream);
        return;
      }

      if (/^\/(?:control|v1|health)(?:\/|$)/.test(path))
        return error(response, 404, "NOT_FOUND");

      const forwarded = incoming.headers["x-forwarded-for"];
      const address = clientAddress(
        incoming.socket.remoteAddress,
        typeof forwarded === "string" ? forwarded : undefined,
        trustedHops,
      );
      for (const name of Object.keys(incoming.headers)) {
        if (
          (name.startsWith("x-alsaf-") && name !== "x-alsaf-csrf") ||
          name.startsWith("x-forwarded-")
        )
          delete incoming.headers[name];
      }
      incoming.headers["x-forwarded-host"] = origin.host;
      incoming.headers["x-forwarded-proto"] = origin.protocol.slice(0, -1);
      if (address) {
        incoming.headers[ingressAddressHeader] = address;
        incoming.headers[ingressSignatureHeader] = signClientAddress(
          address,
          proxySecret,
        );
      }
      dashboard(incoming, response);
    },
  );
}
