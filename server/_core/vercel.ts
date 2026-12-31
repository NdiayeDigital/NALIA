import type { IncomingMessage, ServerResponse } from "node:http";
import { createApiApp } from "./app";

export const config = {
  api: {
    bodyParser: false,
  },
};

const app = createApiApp();

export default function handler(req: IncomingMessage, res: ServerResponse) {
  try {
    const parsed = new URL(req.url || "/", "http://localhost");
    const rewrittenPath = parsed.searchParams.get("__path");
    if (rewrittenPath) {
      parsed.searchParams.delete("__path");
      const cleanSubPath = rewrittenPath.replace(/^\/+/, "");
      if (cleanSubPath.includes("..") || cleanSubPath.includes("\\")) {
        res.statusCode = 400;
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.end(JSON.stringify({ error: "Chemin API invalide." }));
        return;
      }
      const qs = parsed.searchParams.toString();
      req.url = `/api/${cleanSubPath}${qs ? `?${qs}` : ""}`;
    }
    return app(req as Parameters<typeof app>[0], res as Parameters<typeof app>[1]);
  } catch (error) {
    console.error("[Vercel handler error]", error);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify({ error: "Erreur serveur interne." }));
    }
  }
}
