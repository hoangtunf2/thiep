import { Hono } from "hono";
import type { AuthenticatedAdmin } from "./auth/session";
import { securityAndCorsMiddleware } from "./security/headers";
import { createAdminAuthRoutes } from "./routes/admin-auth";
import { createAdminWeddingRoutes } from "./routes/admin-weddings";
import { createAdminGuestRoutes } from "./routes/admin-guests";
import { createAdminDeliveryRoutes } from "./routes/admin-deliveries";
import { createPublicInviteRoutes } from "./routes/public-invites";
import { createPublicMediaRoutes } from "./routes/public-media";
import { createPublicRsvpRoutes } from "./routes/public-rsvp";
import { createPublicWishRoutes } from "./routes/public-wishes";
import { createSmokeAndContractRoutes } from "./routes/smoke";
import { runLifecycleCleanup } from "./security/rate-limit";

export type AppEnv = {
  Bindings: Env;
  Variables: {
    adminUser: AuthenticatedAdmin;
  };
};

export function createApp() {
  const app = new Hono<AppEnv>();

  app.use("*", securityAndCorsMiddleware);

  app.get("/health", (c) => {
    return c.json({
      status: "ok",
      service: "wedding-core",
      apiVersion: "1",
    });
  });

  app.route("/", createSmokeAndContractRoutes());
  app.route("/api/v1/admin/auth", createAdminAuthRoutes());
  app.route("/api/v1/admin/weddings", createAdminWeddingRoutes());
  app.route("/api/v1/admin/weddings", createAdminGuestRoutes());
  app.route("/api/v1/admin/weddings", createAdminDeliveryRoutes());
  app.route("/api/v1/public/invitation", createPublicInviteRoutes());
  app.route("/api/v1/public/media", createPublicMediaRoutes());
  app.route("/api/v1/public/rsvp", createPublicRsvpRoutes());
  app.route("/api/v1/public/wishes", createPublicWishRoutes());

  app.notFound((c) => {
    return c.json(
      {
        error: "NOT_FOUND",
        message: "Resource not found",
      },
      404,
    );
  });

  app.onError((err, c) => {
    console.error(
      JSON.stringify({
        message: "unhandled_worker_error",
        path: new URL(c.req.url).pathname,
        error: err instanceof Error ? err.message : "Unknown error",
      }),
    );
    return c.json(
      {
        error: "INTERNAL_SERVER_ERROR",
        message: "Internal server error",
      },
      500,
    );
  });

  return app;
}

const app = createApp();

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    return app.fetch(request, env, ctx);
  },
  async scheduled(
    controller: ScheduledController,
    env: Env,
    ctx: ExecutionContext,
  ): Promise<void> {
    const work = runLifecycleCleanup(env.DB, { batchLimit: 10 }).then((summary) => {
      console.log(
        JSON.stringify({
          message: "scheduled_lifecycle_cleanup_completed",
          cron: controller.cron,
          ...summary,
        }),
      );
    });
    ctx.waitUntil(work);
    await work;
  },
} satisfies ExportedHandler<Env>;
