/**
 * Wedding Admin V1 — Static Assets Worker (wedding-admin-preview)
 *
 * Strictly NO D1 binding, NO secrets, NO external API proxy.
 * Serves built static SPA assets with strict CSP, no-store, no-referrer, and noindex headers.
 */

interface AdminEnv {
  ASSETS: {
    fetch(request: Request): Promise<Response>;
  };
}

const ADMIN_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data: blob: https:",
  "font-src 'self'",
  "connect-src 'self' https://wedding-core-preview.wedding-core.workers.dev http://127.0.0.1:8787 http://localhost:8787",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
  "form-action 'self'",
].join("; ");

export default {
  async fetch(request: Request, env: AdminEnv): Promise<Response> {
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method Not Allowed", {
        status: 405,
        headers: {
          "Cache-Control": "no-store",
          "X-Robots-Tag": "noindex, nofollow",
        },
      });
    }

    const assetResponse = await env.ASSETS.fetch(request);
    const headers = new Headers(assetResponse.headers);
    headers.set("Content-Security-Policy", ADMIN_CSP);
    headers.set("Cache-Control", "no-store");
    headers.set("Referrer-Policy", "no-referrer");
    headers.set("X-Robots-Tag", "noindex, nofollow");
    headers.set("X-Content-Type-Options", "nosniff");
    headers.set("X-Frame-Options", "DENY");
    headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");

    return new Response(assetResponse.body, {
      status: assetResponse.status,
      statusText: assetResponse.statusText,
      headers,
    });
  },
};
