import { createTRPCProxyClient, httpBatchLink } from "@trpc/client";
import superjson from "superjson";
import type { AppRouter } from "../../../server/routers";
import { getAuthToken } from "./authToken";

function buildSyntheticTrpcErrorResponse(input: RequestInfo | URL, message: string, status: number): Response {
  const urlStr = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
  const isBatch = urlStr.includes("batch=1");
  const payload = {
    error: {
      json: {
        message,
        code: -32603,
        data: {
          code: status === 403 ? "FORBIDDEN" : status === 404 || status === 405 ? "NOT_FOUND" : "INTERNAL_SERVER_ERROR",
          httpStatus: status >= 400 ? status : 502,
        },
      },
    },
  };
  return new Response(JSON.stringify(isBatch ? [payload] : payload), {
    status: status >= 400 ? status : 502,
    headers: { "Content-Type": "application/json" },
  });
}

export async function safeTrpcFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const mergedHeaders = new Headers(init?.headers);
  if (!mergedHeaders.has("Accept")) {
    mergedHeaders.set("Accept", "application/json");
  }

  let response: Response;
  try {
    response = await globalThis.fetch(input, {
      ...(init ?? {}),
      credentials: "include",
      headers: mergedHeaders,
    });
  } catch {
    return buildSyntheticTrpcErrorResponse(
      input,
      "Impossible de joindre le serveur NALIA. Vérifiez votre connexion Internet et réessayez.",
      503,
    );
  }

  const contentType = (response.headers.get("content-type") || "").toLowerCase();
  const rawText = await response.text().catch(() => "");
  const trimmed = rawText.trim();

  const statusLabel = response.status >= 400 ? ` (HTTP ${response.status})` : "";

  if (!trimmed) {
    const message =
      response.status === 404 || response.status === 405
        ? `Le serveur d’authentification est inaccessible sur cette adresse${statusLabel}. Vérifiez le déploiement du backend.`
        : `Réponse vide du serveur${statusLabel}. Veuillez réessayer dans quelques instants.`;
    return buildSyntheticTrpcErrorResponse(input, message, response.status || 502);
  }

  // Convert non-JSON error pages (HTML, plain text, proxy 403/502) into valid tRPC JSON errors
  const looksLikeJson = contentType.includes("application/json") || trimmed.startsWith("{") || trimmed.startsWith("[");
  if (!looksLikeJson) {
    const message =
      response.status === 404 || response.status === 405
        ? `Service serveur indisponible pour le moment${statusLabel}. Réessayez plus tard.`
        : `Le serveur a renvoyé une réponse inattendue${statusLabel}. Vérifiez que le backend /api est bien déployé.`;
    return buildSyntheticTrpcErrorResponse(input, message, response.status || 502);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed) as unknown;
  } catch {
    return buildSyntheticTrpcErrorResponse(
      input,
      `Réponse invalide du serveur${statusLabel}. Veuillez réessayer.`,
      response.status || 502,
    );
  }

  // Normalize plain Express errors like { error: "..." } into tRPC error shape
  if (
    parsed &&
    typeof parsed === "object" &&
    !Array.isArray(parsed) &&
    "error" in parsed &&
    typeof (parsed as { error?: unknown }).error === "string"
  ) {
    return buildSyntheticTrpcErrorResponse(
      input,
      (parsed as { error: string }).error,
      response.status || 403,
    );
  }

  const urlStr = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
  const isBatch = urlStr.includes("batch=1");
  const isValidTrpcShape = isBatch
    ? Array.isArray(parsed) &&
      parsed.length > 0 &&
      parsed.every(item => item && typeof item === "object" && ("result" in item || "error" in item))
    : Boolean(parsed && typeof parsed === "object" && ("result" in parsed || "error" in parsed));

  if (!isValidTrpcShape) {
    return buildSyntheticTrpcErrorResponse(
      input,
      `Format de réponse inattendu du serveur${statusLabel}. Rechargez la page puis réessayez.`,
      response.status >= 400 ? response.status : 502,
    );
  }

  return new Response(trimmed, {
    status: response.status,
    statusText: response.statusText,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

export const trpcClient = createTRPCProxyClient<AppRouter>({
  links: [
    httpBatchLink({
      url: "/api/trpc",
      transformer: superjson,
      headers() {
        const token = getAuthToken();
        return token ? { Authorization: `Bearer ${token}` } : {};
      },
      fetch: safeTrpcFetch,
    }),
  ],
});
