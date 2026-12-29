import { Hono } from "hono";
import type { AppEnv } from "../worker";
import { publicResolveSchema } from "../security/validation";
import { checkRateLimit } from "../security/rate-limit";
import {
  buildPublicInvitationDto,
  recordExplicitInvitationOpen,
  resolveActiveInvitationContext,
} from "../domain/invitations/service";

export function createPublicInviteRoutes() {
  const router = new Hono<AppEnv>();

  // Crawler / prefetch safety: GET or HEAD never touch guest data or increment open counters
  router.on(["GET", "HEAD"], "/resolve", (c) => {
    return c.json(
      { error: "METHOD_NOT_ALLOWED", message: "Use POST with token in JSON body" },
      405,
    );
  });

  router.on(["GET", "HEAD"], "/open", (c) => {
    return c.json(
      { error: "METHOD_NOT_ALLOWED", message: "Use POST with token in JSON body" },
      405,
    );
  });

  router.post("/resolve", async (c) => {
    const clientIp = c.req.header("CF-Connecting-IP") ?? c.req.header("X-Forwarded-For") ?? "local";
    const maxPerMinute = Math.max(5, Number(c.env.RATE_LIMIT_PUBLIC_PER_MINUTE ?? "60") || 60);
    const rate = await checkRateLimit(c.env.DB, `pub:resolve:${clientIp}`, maxPerMinute, 60_000);
    if (!rate.allowed) {
      return c.json(
        { error: "RATE_LIMITED", message: "Too many requests, please try again shortly" },
        429,
      );
    }

    const rawBody = await c.req.json().catch(() => null);
    const parsed = publicResolveSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        { error: "VALIDATION_ERROR", message: "Invalid invitation token payload" },
        400,
      );
    }

    const resolved = await resolveActiveInvitationContext(c.env.DB, parsed.data.token);
    if (!resolved) {
      return c.json(
        { error: "INVITATION_NOT_FOUND", message: "Invitation not found or no longer active" },
        404,
      );
    }

    const dto = await buildPublicInvitationDto(c.env.DB, resolved);
    if (!dto) {
      return c.json(
        { error: "INVITATION_NOT_FOUND", message: "Invitation not found or no longer active" },
        404,
      );
    }
    return c.json(dto, 200);
  });

  // Explicit open event triggered by user interaction (e.g., tapping envelope), separate from resolve/prefetch
  router.post("/open", async (c) => {
    const clientIp = c.req.header("CF-Connecting-IP") ?? c.req.header("X-Forwarded-For") ?? "local";
    const maxPerMinute = Math.max(5, Number(c.env.RATE_LIMIT_PUBLIC_PER_MINUTE ?? "60") || 60);
    const rate = await checkRateLimit(c.env.DB, `pub:open:${clientIp}`, maxPerMinute, 60_000);
    if (!rate.allowed) {
      return c.json(
        { error: "RATE_LIMITED", message: "Too many requests, please try again shortly" },
        429,
      );
    }

    const rawBody = await c.req.json().catch(() => null);
    const parsed = publicResolveSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        { error: "VALIDATION_ERROR", message: "Invalid invitation token payload" },
        400,
      );
    }

    const opened = await recordExplicitInvitationOpen(c.env.DB, parsed.data.token);
    if (!opened.ok) {
      return c.json(
        { error: "INVITATION_NOT_FOUND", message: "Invitation not found or no longer active" },
        404,
      );
    }

    return c.json({ ok: true, openedAt: opened.openedAt }, 200);
  });

  return router;
}
