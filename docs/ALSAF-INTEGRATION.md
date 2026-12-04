# Integration handover for Mahmoud

## Endpoints

The zero-cost pilot runs locally. Hosted engine, dashboard, health and OpenAPI URLs require a verified zero-cost deployment. Once assigned, use the engine origin for /v1/chat/completions, /openapi.json, /health/live and /health/ready. Share those origins with the team before updating the Alsaf allowlist.

## Call from the mini-application backend

Set ALSAF_ENGINE_URL, MINI_APP_ID and MINI_APP_ENGINE_KEY in the application’s backend secret manager. Derive the user ID from the application’s verified Alsaf session before calling the gateway. The engine treats this identifier as application-asserted.

```js
export async function askAlsaf(authenticatedAlsafUserId, question, signal) {
  const response = await fetch(
    new URL("/v1/chat/completions", process.env.ALSAF_ENGINE_URL),
    {
      method: "POST",
      headers: {
        Authorization: "Bearer " + process.env.MINI_APP_ENGINE_KEY,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        app_id: process.env.MINI_APP_ID,
        user_id: authenticatedAlsafUserId,
        messages: [{ role: "user", content: question }],
        max_tokens: 512,
        stream: false,
      }),
      signal,
    },
  );
  const payload = await response.json();
  if (!response.ok) return { error: payload.error, status: response.status };
  return { answer: payload.choices[0].message.content, usage: payload.usage };
}
```

For streaming, send stream: true. Relay response.body as text/event-stream from the mini-application backend to its client, with Cache-Control: no-store, no-transform. Pass the browser-disconnect signal to the engine call where available. Consume data events incrementally and handle either a terminal [DONE] or an error event. Keep application keys private to backend runtimes.

```sh
curl --no-buffer --fail-with-body "${ALSAF_ENGINE_URL}/v1/chat/completions" \
  -H "Authorization: Bearer ${MINI_APP_ENGINE_KEY}" \
  -H "Content-Type: application/json" \
  --data '{"app_id":"example-app","user_id":"example-user","messages":[{"role":"user","content":"اشرح لي مفهوم البرمجة الكائنية"}],"max_tokens":512,"stream":true}'
```

[API schemas, error codes and retry semantics](API.md). Daily defaults are 200 requests per application and 20 per application-user pair in UTC. The default per-app output cap is 512 tokens. The project has an $8 USD monthly budget. Admission may close while unresolved charges hold capacity. Application access and limits are managed by engine administrators.

## Synchronization contract for confirmation

The engine calls GET https://api.alsafapp.com/api/v1/engine/mini-apps from its server, with the project’s dedicated bearer service credential. The successful response wraps the complete snapshot in a mini_apps array, including stopped apps. Each entry has id, name, description (string or null), logo_url (HTTPS or null), is_enabled (Boolean) and updated_at (ISO-8601 with a UTC offset). An empty mini_apps array is a valid full snapshot. An incomplete page must never be returned as a successful full snapshot because missing IDs are disabled.

The authenticated endpoint returned HTTP 200 and the observed response matched this contract. The same envelope is exercised with fixtures. Coordinate a rotated service credential through the secret manager.

Ordinary mini-application requests are backend-to-backend and require no browser CORS exception. Register the final engine origin in Alsaf where its outbound allowlist requires it. The dashboard control plane uses its own exact origin through a same-origin proxy.
