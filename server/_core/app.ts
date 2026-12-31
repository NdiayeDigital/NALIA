import crypto from "node:crypto";
import express from "express";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { appRouter } from "../routers";
import { createContext } from "./context";
import { ENV } from "./env";
import { notificationEmitter, runDueRemindersTick, type BroadcastNotification } from "../notificationsHub";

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

  // SasPay payment webhook (raw body HMAC-SHA256 verification)
  app.post(
    "/api/webhooks/saspay",
    express.raw({ type: "application/json", limit: "256kb" }),
    (req, res) => {
      const secret = process.env.SASPAY_WEBHOOK_SECRET?.trim();
      if (!secret) {
        return res.status(503).json({ error: "Webhook non configuré." });
      }
      const sigHeader =
        (typeof req.headers["x-saspay-signature"] === "string" && req.headers["x-saspay-signature"]) ||
        (typeof req.headers["x-webhook-signature"] === "string" && req.headers["x-webhook-signature"]) ||
        "";
      const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      if (!sigHeader || rawBody.length === 0) {
        return res.status(401).json({ error: "Signature manquante." });
      }
      const expectedHex = crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
      const providedHex = sigHeader.replace(/^sha256=/i, "").trim().toLowerCase();
      const bufA = Buffer.from(expectedHex, "hex");
      const bufB = Buffer.from(providedHex, "hex");
      if (bufA.length !== bufB.length || !crypto.timingSafeEqual(bufA, bufB)) {
        return res.status(401).json({ error: "Signature invalide." });
      }
      try {
        const event = JSON.parse(rawBody.toString("utf8")) as { event?: string; status?: string; reference?: string };
        console.info("[SasPay webhook]", event.event || "unknown", event.status || "n/a");
        return res.status(200).json({ received: true });
      } catch {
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
      return res.status(503).json({ error: "CRON_SECRET non configuré." });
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
      console.error("[Cron reminders]", error instanceof Error ? error.message : "UNKNOWN");
      return res.status(500).json({ error: "Erreur lors du traitement des rappels." });
    }
  });

  // Real-time Server-Sent Events stream for instant WhatsApp-style notifications
  app.get("/api/notifications/stream", (req, res) => {
    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders?.();
    res.write("retry: 3000\n: connected\n\n");

    const onNotification = (item: BroadcastNotification) => {
      try {
        res.write(`event: notification\ndata: ${JSON.stringify(item)}\n\n`);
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

  // Guarantee JSON errors for any unexpected /api failure (never empty/HTML body)
  app.use("/api", (err: unknown, req: express.Request, res: express.Response, _next: express.NextFunction) => {
    const status = typeof (err as { status?: unknown })?.status === "number" ? (err as { status: number }).status : 500;
    const message = err instanceof Error ? err.message : "Erreur serveur interne.";
    if (req.originalUrl.includes("/api/trpc")) {
      const isBatch = req.originalUrl.includes("batch=1");
      const payload = {
        error: {
          json: {
            message,
            code: -32603,
            data: { code: "INTERNAL_SERVER_ERROR", httpStatus: status },
          },
        },
      };
      return res.status(status).json(isBatch ? [payload] : payload);
    }
    return res.status(status).json({ error: message });
  });

  return app;
}
