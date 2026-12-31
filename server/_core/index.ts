import "dotenv/config";
import crypto from "node:crypto";
import express from "express";
import { createServer } from "http";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { appRouter } from "../routers";
import { createContext } from "./context";
import { ENV } from "./env";
import { serveStatic, setupVite } from "./vite";

async function startServer() {
  const app = express();
  const server = createServer(app);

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
    next();
  });

  // Block cross-origin state-changing API calls when an Origin header is present.
  app.use("/api/trpc", (req, res, next) => {
    if (req.method !== "GET" && req.method !== "HEAD" && req.method !== "OPTIONS") {
      const origin = req.headers.origin;
      if (origin && typeof origin === "string") {
        try {
          const originHost = new URL(origin).host.toLowerCase();
          const fwdHost = typeof req.headers["x-forwarded-host"] === "string"
            ? req.headers["x-forwarded-host"].split(",")[0]!.trim().toLowerCase()
            : "";
          const reqHost = (req.headers.host || "").toLowerCase();
          const allowed = (fwdHost && originHost === fwdHost) || (reqHost && originHost === reqHost);
          if (!allowed) {
            return res.status(403).json({ error: "Requête cross-origin refusée." });
          }
        } catch {
          return res.status(403).json({ error: "Origine invalide." });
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
        // Persistance de la validation d'abonnement à brancher sur la table payments / salons une fois l'API SasPay confirmée.
        return res.status(200).json({ received: true });
      } catch {
        return res.status(400).json({ error: "Charge utile invalide." });
      }
    },
  );

  app.use(express.json({ limit: "2mb" }));
  app.use(express.urlencoded({ limit: "2mb", extended: true }));
  app.get("/api/health", (_req, res) => res.json({ status: "ok" }));

  // tRPC API
  app.use(
    "/api/trpc",
    createExpressMiddleware({
      router: appRouter,
      createContext,
    })
  );

  // development mode uses Vite, production mode uses static files
  if (process.env.NODE_ENV === "development") {
    await setupVite(app, server);
  } else {
    serveStatic(app);
  }

  const port = Number(process.env.PORT || "3000");
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error("Invalid PORT");
  server.on("error", error => {
    console.error("Server failed:", error.message);
    process.exit(1);
  });
  server.listen(port, "0.0.0.0", () =>
    console.log(`NALIA server listening on port ${port}`)
  );
}

startServer().catch(error => {
  console.error(error);
  process.exit(1);
});
