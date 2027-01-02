import crypto from "node:crypto";
import express from "express";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { eq } from "drizzle-orm";
import { processedWebhookEvents, salons } from "../../drizzle/schema";
import { filterNotificationsForViewer } from "../booking";
import { getDb, safeDbErrorCode } from "../db";
import { verifyAdminMfaToken } from "../adminAuth";
import { verifyBearerToken } from "../otpAuth";
import { appRouter } from "../routers";
import { createContext } from "./context";
import { ENV } from "./env";
import { notificationEmitter, runDueRemindersTick, type BroadcastNotification } from "../notificationsHub";

const seenWebhookIdsMemory = new Set<string>();
const MAX_SEEN_WEBHOOK_IDS = 5_000;
const WEBHOOK_MAX_CLOCK_SKEW_MS = 5 * 60 * 1000;

const PRODUCTION_CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; img-src 'self' data: blob: https:; connect-src 'self' https: wss:; worker-src 'self' blob:; frame-src 'self' https://link.saspay.me; object-src 'none'; base-uri 'self'; form-action 'self' https://link.saspay.me";

async function recordWebhookEventOnce(input: {
  eventId: string;
  provider: string;
  eventType: string;
  status: string;
}): Promise<boolean> {
  const db = await getDb();
  if (!db) {
    if (seenWebhookIdsMemory.has(input.eventId)) return false;
    if (seenWebhookIdsMemory.size >= MAX_SEEN_WEBHOOK_IDS) {
      const first = seenWebhookIdsMemory.values().next().value;
      if (first) seenWebhookIdsMemory.delete(first);
    }
    seenWebhookIdsMemory.add(input.eventId);
    return true;
  }
  try {
    const inserted = await db
      .insert(processedWebhookEvents)
      .values({
        eventId: input.eventId.slice(0, 191),
        provider: input.provider.slice(0, 32),
        eventType: input.eventType.slice(0, 64),
        status: input.status.slice(0, 32),
      })
      .onConflictDoNothing({ target: processedWebhookEvents.eventId })
      .returning({ eventId: processedWebhookEvents.eventId });
    return inserted.length > 0;
  } catch (error) {
    // Graceful fallback before migration 0010 is executed in Supabase
    if (safeDbErrorCode(error) === "42P01") {
      if (seenWebhookIdsMemory.has(input.eventId)) return false;
      seenWebhookIdsMemory.add(input.eventId);
      return true;
    }
    throw error;
  }
}

export function createApiApp() {
  const app = express();

  // Security hardening headers (avoid X-Frame-Options: DENY so preview iframe keeps working)
  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("Cross-Origin-Resource-Policy", "same-site");
    res.setHeader("X-Permitted-Cross-Domain-Policies", "none");
    res.setHeader("Permissions-Policy", "camera=(self), microphone=(), geolocation=()");
    if (ENV.isProduction || req.headers["x-forwarded-proto"] === "https") {
      res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
    }
    if (ENV.isProduction) {
      res.setHeader("Content-Security-Policy", PRODUCTION_CSP);
    }
    if (req.path === "/sw.js" || req.path.startsWith("/api/")) {
      res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
    }
    next();
  });

  // Block cross-origin state-changing API calls when an Origin header is present,
  // while supporting reverse proxies (Cloud Run / Vercel / preview iframes) and Sec-Fetch-Site.
  app.use("/api/trpc", (req, res, next) => {
    if (req.method !== "GET" && req.method !== "HEAD" && req.method !== "OPTIONS") {
      const sendTrpcForbidden = (message: string) => {
        const isBatch = String(req.originalUrl || "").includes("batch=1");
        const errPayload = {
          error: {
            json: {
              message,
              code: -32003,
              data: { code: "FORBIDDEN", httpStatus: 403 },
            },
          },
        };
        return res.status(403).json(isBatch ? [errPayload] : errPayload);
      };

      const secFetchSite = String(req.headers["sec-fetch-site"] || "").toLowerCase();
      const origin = req.headers.origin;
      if (origin && typeof origin === "string" && secFetchSite !== "same-origin") {
        try {
          const originHost = new URL(origin).host.toLowerCase();
          const fwdHost = typeof req.headers["x-forwarded-host"] === "string"
            ? req.headers["x-forwarded-host"].split(",")[0]!.trim().toLowerCase()
            : "";
          const reqHost = (req.headers.host || "").toLowerCase();
          let appHost = "";
          if (ENV.appUrl) {
            try { appHost = new URL(ENV.appUrl).host.toLowerCase(); } catch { appHost = ""; }
          }
          const isSamePreviewProxy =
            !ENV.isProduction &&
            (reqHost.startsWith("127.0.0.1:") || reqHost.startsWith("localhost:")) &&
            (originHost === reqHost || originHost.endsWith(".run.app"));
          const allowed =
            (fwdHost && originHost === fwdHost) ||
            (reqHost && originHost === reqHost) ||
            (appHost && originHost === appHost) ||
            isSamePreviewProxy;
          if (!allowed) {
            return sendTrpcForbidden("Requête cross-origin refusée.");
          }
        } catch {
          return sendTrpcForbidden("Origine invalide.");
        }
      }
    }
    next();
  });

  // SasPay payment webhook (raw body HMAC-SHA256 verification + replay & idempotency guard)
  app.post(
    "/api/webhooks/saspay",
    express.raw({ type: "application/json", limit: "256kb" }),
    async (req, res) => {
      const secret = process.env.SASPAY_WEBHOOK_SECRET?.trim();
      if (!secret) {
        return res.status(503).json({ error: "Service de notification indisponible." });
      }
      const sigHeader =
        (typeof req.headers["x-saspay-signature"] === "string" && req.headers["x-saspay-signature"]) ||
        (typeof req.headers["x-webhook-signature"] === "string" && req.headers["x-webhook-signature"]) ||
        "";
      const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      if (!sigHeader || rawBody.length === 0) {
        return res.status(401).json({ error: "Signature manquante." });
      }

      // Optional timestamp replay guard when provider includes a timestamp header
      const tsHeader =
        (typeof req.headers["x-saspay-timestamp"] === "string" && req.headers["x-saspay-timestamp"]) ||
        (typeof req.headers["x-webhook-timestamp"] === "string" && req.headers["x-webhook-timestamp"]) ||
        "";
      if (tsHeader) {
        const parsedTs = Number(tsHeader);
        const tsMs = Number.isFinite(parsedTs)
          ? parsedTs < 10_000_000_000
            ? parsedTs * 1000
            : parsedTs
          : Date.parse(tsHeader);
        if (!Number.isFinite(tsMs) || Math.abs(Date.now() - tsMs) > WEBHOOK_MAX_CLOCK_SKEW_MS) {
          return res.status(401).json({ error: "Horodatage expiré." });
        }
      }

      const expectedHex = crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
      const providedHex = sigHeader.replace(/^sha256=/i, "").trim().toLowerCase();
      if (!/^[0-9a-f]+$/.test(providedHex)) {
        return res.status(401).json({ error: "Signature invalide." });
      }
      const bufA = Buffer.from(expectedHex, "hex");
      const bufB = Buffer.from(providedHex, "hex");
      if (bufA.length !== bufB.length || !crypto.timingSafeEqual(bufA, bufB)) {
        return res.status(401).json({ error: "Signature invalide." });
      }

      try {
        const event = JSON.parse(rawBody.toString("utf8")) as {
          id?: string;
          event_id?: string;
          reference?: string;
          event?: string;
          status?: string;
        };
        const eventType = typeof event.event === "string" ? event.event.slice(0, 64) : "unknown";
        const status = typeof event.status === "string" ? event.status.slice(0, 32) : "n/a";
        const rawEventId =
          (typeof event.id === "string" && event.id.trim()) ||
          (typeof event.event_id === "string" && event.event_id.trim()) ||
          (typeof event.reference === "string" && `${event.reference.trim()}:${status}`) ||
          `sha256:${crypto.createHash("sha256").update(rawBody).digest("hex")}`;

        const isFresh = await recordWebhookEventOnce({
          eventId: `saspay:${rawEventId}`,
          provider: "saspay",
          eventType,
          status,
        });
        if (!isFresh) {
          return res.status(200).json({ received: true, duplicate: true });
        }

        console.info("[SasPay webhook]", eventType, status);
        return res.status(200).json({ received: true });
      } catch (error) {
        console.error(`[SasPay webhook] failed (${safeDbErrorCode(error)})`);
        return res.status(400).json({ error: "Charge utile invalide." });
      }
    },
  );

  app.use(express.json({ limit: "2mb" }));
  app.use(express.urlencoded({ limit: "2mb", extended: true }));
  app.get("/api/health", (_req, res) => res.json({ status: "ok" }));

  // Optional serverless cron endpoint (e.g. Vercel Cron) protected by CRON_SECRET
  app.get("/api/cron/reminders", async (req, res) => {
    const cronSecret = process.env.CRON_SECRET?.trim();
    if (!cronSecret) {
      return res.status(503).json({ error: "Service de planification indisponible." });
    }
    const authHeader = typeof req.headers.authorization === "string" ? req.headers.authorization : "";
    const provided = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    const hashA = crypto.createHash("sha256").update(provided).digest();
    const hashB = crypto.createHash("sha256").update(cronSecret).digest();
    if (!provided || !crypto.timingSafeEqual(hashA, hashB)) {
      return res.status(401).json({ error: "Non autorisé." });
    }
    try {
      const processed = await runDueRemindersTick();
      return res.status(200).json({ ok: true, processed });
    } catch (error) {
      console.error(`[Cron reminders] (${safeDbErrorCode(error)})`);
      return res.status(500).json({ error: "Erreur lors du traitement des rappels." });
    }
  });

  // Real-time Server-Sent Events stream filtered strictly by viewer permissions
  app.get("/api/notifications/stream", async (req, res) => {
    let viewer: { role?: string; accountType?: string; ownedSalonCodes?: string[] } | null = null;
    try {
      const authHeader = typeof req.headers.authorization === "string" ? req.headers.authorization : undefined;
      if (authHeader) {
        const adminUser = await verifyAdminMfaToken(authHeader);
        if (adminUser) {
          viewer = { role: "admin", accountType: "user" };
        } else {
          const regularUser = await verifyBearerToken(authHeader);
          if (regularUser) {
            const ownedSalonCodes: string[] = [];
            if (regularUser.accountType === "salon") {
              const db = await getDb();
              if (db) {
                const rows = await db
                  .select({ publicCode: salons.publicCode })
                  .from(salons)
                  .where(eq(salons.ownerUserId, Number(regularUser.id)));
                for (const r of rows) ownedSalonCodes.push(r.publicCode.toUpperCase());
              }
            }
            viewer = {
              role: "user",
              accountType: regularUser.accountType,
              ownedSalonCodes,
            };
          }
        }
      }
    } catch {
      viewer = null;
    }

    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders?.();
    res.write("retry: 3000\n: connected\n\n");

    const onNotification = (item: BroadcastNotification) => {
      try {
        const allowed = filterNotificationsForViewer([item], viewer);
        if (allowed.length === 0) return;
        res.write(`event: notification\ndata: ${JSON.stringify(allowed[0])}\n\n`);
      } catch {
        // client closed
      }
    };

    const heartbeat = setInterval(() => {
      try {
        res.write(": ping\n\n");
      } catch {
        clearInterval(heartbeat);
      }
    }, 25_000);

    // On Vercel Serverless, close cleanly before maxDuration so EventSource reconnects without 504 errors
    const serverlessCloseTimer = process.env.VERCEL
      ? setTimeout(() => {
          clearInterval(heartbeat);
          notificationEmitter.off("notification", onNotification);
          try {
            res.end();
          } catch {
            // already closed
          }
        }, 20_000)
      : null;

    notificationEmitter.on("notification", onNotification);

    req.on("close", () => {
      clearInterval(heartbeat);
      if (serverlessCloseTimer) clearTimeout(serverlessCloseTimer);
      notificationEmitter.off("notification", onNotification);
    });
  });

  // tRPC API
  app.use(
    "/api/trpc",
    createExpressMiddleware({
      router: appRouter,
      createContext,
    }),
  );

  // Guarantee sanitized JSON errors for any unexpected /api failure (never expose internals)
  app.use("/api", (err: unknown, req: express.Request, res: express.Response, _next: express.NextFunction) => {
    const rawStatus = typeof (err as { status?: unknown })?.status === "number" ? (err as { status: number }).status : 500;
    const status = rawStatus >= 400 && rawStatus <= 599 ? rawStatus : 500;
    console.error(`[API] Unhandled error status=${status} code=${safeDbErrorCode(err)}`);
    const message =
      status === 413
        ? "Charge utile trop volumineuse."
        : status >= 400 && status < 500
          ? "Requête invalide."
          : "Erreur serveur interne.";
    if (req.originalUrl.includes("/api/trpc")) {
      const isBatch = req.originalUrl.includes("batch=1");
      const payload = {
        error: {
          json: {
            message,
            code: status >= 500 ? -32603 : -32600,
            data: { code: status >= 500 ? "INTERNAL_SERVER_ERROR" : "BAD_REQUEST", httpStatus: status },
          },
        },
      };
      return res.status(status).json(isBatch ? [payload] : payload);
    }
    return res.status(status).json({ error: message });
  });

  return app;
}
