// PortalOps front door on Cloudflare: forwards every request to the app on Render and returns its answer unchanged.
// Use it when visitors cannot reach the app's Render address directly. Setup: deploy/cloudflare-worker/README.md
//
// Variables (Worker → Settings → Variables and Secrets):
//   PROXY_SECRET  (secret) the same value as PORTALOPS_PROXY_SECRET on Render, so the app can tell visitors apart
//   ORIGIN        (optional) the app's address; defaults to the one below
const DEFAULT_ORIGIN = "https://portalops.onrender.com";

export default {
  async fetch(request, env = {}) {
    const origin = (env.ORIGIN || DEFAULT_ORIGIN).replace(/\/+$/, "");
    const url = new URL(request.url);

    const headers = new Headers(request.headers);
    headers.delete("host");
    // Only this Worker may say who the visitor is: whatever the visitor sent under these names is dropped.
    headers.delete("x-portalops-proxy-secret");
    headers.delete("x-portalops-client-ip");
    const visitor = request.headers.get("cf-connecting-ip");
    if (env.PROXY_SECRET && visitor) {
      headers.set("x-portalops-proxy-secret", env.PROXY_SECRET);
      headers.set("x-portalops-client-ip", visitor);
    }

    const init = { method: request.method, headers, redirect: "manual" }; // redirects (GitHub sign-in) go to the browser
    if (request.method !== "GET" && request.method !== "HEAD") Object.assign(init, { body: request.body, duplex: "half" });
    try {
      return await fetch(origin + url.pathname + url.search, init);
    } catch {
      return new Response("PortalOps is not answering right now. Please try again in a minute.", { status: 502, headers: { "content-type": "text/plain; charset=utf-8" } });
    }
  },
};
