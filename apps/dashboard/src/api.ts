export class RequestError extends Error {
  constructor(
    public status: number,
    public code: string,
    public requestId?: string,
  ) {
    super(code);
  }
}
let inFlight: Promise<boolean> | undefined;
async function renew() {
  const perform = async () => {
    const access = await fetch("/api/control/auth/me", { cache: "no-store" });
    if (access.ok) return true;
    if (access.status !== 401) return false;
    return (
      await fetch("/api/control/auth/refresh", {
        method: "POST",
        headers: { "x-alsaf-csrf": "1" },
      })
    ).ok;
  };
  inFlight ??= (async () =>
    navigator.locks
      ? await navigator.locks.request("alsaf-refresh", perform)
      : await perform())().finally(() => {
    inFlight = undefined;
  });
  return inFlight;
}
export async function api<T>(
  path: string,
  method = "GET",
  payload?: unknown,
): Promise<T> {
  const request = () =>
    fetch("/api/control/" + path, {
      method,
      cache: "no-store",
      headers: {
        "x-alsaf-csrf": "1",
        ...(payload === undefined
          ? {}
          : { "content-type": "application/json" }),
      },
      body: payload === undefined ? undefined : JSON.stringify(payload),
    });
  let response = await request();
  if (
    response.status === 401 &&
    !["auth/login", "auth/logout"].includes(path) &&
    (await renew())
  )
    response = await request();
  if (response.status === 204) return undefined as T;
  const value = await response.json();
  if (!response.ok)
    throw new RequestError(
      response.status,
      value.error?.code ?? "SERVICE_UNAVAILABLE",
      value.error?.request_id,
    );
  return value as T;
}
