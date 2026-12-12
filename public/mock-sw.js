/* Backend Studio mock API service worker.
 * Intercepts same-origin /mock-api/* fetches and brokers them to the page's
 * SQLite-backed request executor over BroadcastChannel.
 */
const CHANNEL_NAME = "backend-studio-mock-v1";
const TIMEOUT_MS = 30000;

self.addEventListener("install", (event) => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname !== "/mock-api" && !url.pathname.startsWith("/mock-api/")) return;
  event.respondWith(proxy(event.request, url));
});

async function proxy(request, url) {
  const id = crypto.randomUUID();
  let body = null;
  if (request.method !== "GET" && request.method !== "HEAD") {
    body = await request.text();
  }

  const headers = {};
  request.headers.forEach((value, key) => {
    headers[key] = value;
  });

  const channel = new BroadcastChannel(CHANNEL_NAME);
  const payload = {
    method: request.method,
    url: url.pathname + url.search,
    headers,
    body,
  };

  const outcome = await new Promise((resolve) => {
    const timer = setTimeout(() => resolve({ __timeout: true }), TIMEOUT_MS);
    channel.onmessage = (event) => {
      const message = event.data;
      if (!message || message.type !== "response" || message.id !== id) return;
      clearTimeout(timer);
      channel.close();
      resolve({ response: message.payload });
    };
    channel.postMessage({ type: "request", id, payload });
  });

  if (outcome.__timeout) {
    return new Response(
      JSON.stringify({
        error: {
          code: "bridge_timeout",
          message: "The page-side SQLite executor did not answer within 30s. Keep a Backend Studio tab open.",
        },
      }),
      {
        status: 504,
        headers: {
          "content-type": "application/json; charset=utf-8",
          "x-mock-api": "1",
          "x-mock-transport": "service-worker-timeout",
        },
      },
    );
  }

  const result = outcome.response;
  if (!result) {
    return new Response(
      JSON.stringify({ error: { code: "bridge_error", message: "Empty executor response." } }),
      {
        status: 502,
        headers: { "content-type": "application/json; charset=utf-8", "x-mock-api": "1" },
      },
    );
  }

  const responseHeaders = new Headers(result.headers || {});
  responseHeaders.set("x-mock-api", "1");
  responseHeaders.set("x-mock-transport", "service-worker");
  return new Response(JSON.stringify(result.body ?? null), {
    status: result.status || 500,
    statusText: result.statusText || "",
    headers: responseHeaders,
  });
}
