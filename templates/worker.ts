export interface TemplatesEnv {
  ASSETS: {
    fetch(request: Request): Promise<Response>;
  };
}

/**
 * Security headers for static Guest Templates Worker (`wedding-templates-preview`).
 * - Strict noindex / no-referrer / X-Frame-Options: DENY
 * - Zero D1, zero secrets, zero token logging
 * - Allows inline styles/data-URI fonts required by WB-05 V14 original index.html while restricting scripts to 'self'
 *   and connect-src strictly to Wedding Core Preview API.
 */
const TEMPLATE_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' https: data:",
  "media-src 'self' https://wedding-core-preview.wedding-core.workers.dev http://127.0.0.1:8787 http://localhost:8787",
  "font-src 'self' data:",
  "connect-src 'self' https://wedding-core-preview.wedding-core.workers.dev http://127.0.0.1:8787 http://localhost:8787",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
].join("; ");

function applySecurityHeaders(response: Response, isHtml: boolean): Response {
  const headers = new Headers(response.headers);
  headers.set("Content-Security-Policy", TEMPLATE_CSP);
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("X-Frame-Options", "DENY");
  headers.set("Referrer-Policy", "no-referrer");
  headers.set("X-Robots-Tag", "noindex, nofollow");
  headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  if (isHtml) {
    headers.set("Cache-Control", "no-store");
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export default {
  async fetch(request: Request, env: TemplatesEnv): Promise<Response> {
    const url = new URL(request.url);
    const pathname = url.pathname;

    // Live guest invitation route: /i/<opaque-token> (never log token)
    // Serves neutral bootstrap shell which dispatches strictly by resolved (template.id, template.version).
    if (pathname.startsWith("/i/")) {
      const guestReq = new Request(
        new URL("/guest-bootstrap.html", url.origin).toString(),
        { method: "GET" },
      );
      const res = await env.ASSETS.fetch(guestReq);
      return applySecurityHeaders(res, true);
    }

    // Serve static preview or assets directly
    const assetRes = await env.ASSETS.fetch(request);
    if (assetRes.status === 404) {
      return applySecurityHeaders(
        new Response("Không tìm thấy trang yêu cầu.", {
          status: 404,
          headers: { "Content-Type": "text/plain; charset=utf-8" },
        }),
        true,
      );
    }

    const ct = assetRes.headers.get("Content-Type") || "";
    const isDynamicJs =
      pathname.endsWith("/guest-bootstrap.js") ||
      pathname.endsWith("/renderer-registry.js") ||
      pathname.endsWith("/wb05-live-resolver.js") ||
      pathname.endsWith("/champagne-live-resolver.js") ||
      pathname.endsWith("/motion.js");
    return applySecurityHeaders(assetRes, ct.includes("text/html") || isDynamicJs);
  },
};
