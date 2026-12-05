import { isIP } from "node:net";
import type { NextRequest } from "next/server";
import { verifiedClientAddress } from "../../../../src/client-address";

type Params = { params: Promise<{ parts: string[] }> };
const targets = [
  /^auth\/(login|refresh|logout|me|password)$/,
  /^applications$/,
  /^applications\/sync$/,
  /^applications\/[a-zA-Z0-9_.-]{1,128}(\/keys\/(generate|rotate|revoke|reveal|copy))?$/,
  /^analytics$/,
  /^developers(\/[a-f0-9-]{36}\/(activate|suspend|delete|reset))?$/,
  /^audit$/,
  /^settings$/,
  /^service-limits(?:\/[a-zA-Z0-9_.-]{1,128}(?:\/approval-ceiling|\/members|\/requests(?:\/[0-9a-f-]{36})?)?)?$/,
];
const headers = {
  "cache-control": "private, no-store",
  "x-content-type-options": "nosniff",
};
function fail(code: string, status: number) {
  return Response.json({ error: { code } }, { status, headers });
}

async function proxy(request: NextRequest, context: Params) {
  const path = (await context.params).parts.join("/");
  if (
    !targets.some((target) => target.test(path)) ||
    path.split("/").some((part) => part === "." || part === "..")
  )
    return fail("NOT_FOUND", 404);
  const dashboard = process.env.DASHBOARD_URL ?? "http://localhost:3000";
  const localEngine = process.env.ENGINE_INTERNAL_URL;
  const engine = localEngine ?? process.env.ENGINE_PUBLIC_URL;
  const secret = process.env.DASHBOARD_PROXY_SECRET;
  if (!engine || !secret) return fail("SERVICE_UNAVAILABLE", 503);
  if (
    request.method !== "GET" &&
    (request.headers.get("origin") !== dashboard ||
      request.headers.get("x-alsaf-csrf") !== "1")
  )
    return fail("CSRF_REQUIRED", 403);
  try {
    const forward = new Headers({ "x-alsaf-dashboard": secret });
    for (const name of ["cookie", "content-type", "origin", "x-alsaf-csrf"]) {
      const value = request.headers.get(name);
      if (value) forward.set(name, value);
    }
    const client = localEngine
      ? verifiedClientAddress(request.headers, secret)
      : process.env.VERCEL
        ? request.headers.get("x-vercel-forwarded-for")?.split(",")[0].trim()
        : "127.0.0.1";
    if (!client || !isIP(client)) return fail("SERVICE_UNAVAILABLE", 503);
    forward.set("x-alsaf-client-ip", client);
    let body: ArrayBuffer | undefined;
    if (request.method !== "GET" && request.body) {
      const reader = request.body.getReader();
      const chunks: Uint8Array[] = [];
      let length = 0;
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          length += value.length;
          if (length > 128 * 1024) return fail("INVALID_REQUEST", 413);
          chunks.push(value);
        }
      } finally {
        await reader.cancel().catch(() => undefined);
      }
      body = Uint8Array.from(Buffer.concat(chunks)).buffer;
    }
    const response = await fetch(
      new URL("/control/" + path + request.nextUrl.search, engine),
      {
        method: request.method,
        headers: forward,
        body,
        signal: AbortSignal.timeout(25_000),
        redirect: "error",
        cache: "no-store",
      },
    );
    const output = new Headers(headers);
    for (const name of ["content-type", "retry-after", "x-request-id"]) {
      const value = response.headers.get(name);
      if (value) output.set(name, value);
    }
    for (const value of response.headers.getSetCookie())
      output.append("set-cookie", value);
    return new Response(response.body, {
      status: response.status,
      headers: output,
    });
  } catch {
    return fail("SERVICE_UNAVAILABLE", 503);
  }
}
export { proxy as GET, proxy as POST, proxy as PUT };
