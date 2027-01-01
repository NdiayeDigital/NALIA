import { NOT_ADMIN_ERR_MSG, UNAUTHED_ERR_MSG } from "@shared/const";
import { initTRPC, TRPCError } from "@trpc/server";
import superjson from "superjson";
import type { TrpcContext } from "./context";

const SENSITIVE_ERROR_PATTERN =
  /failed query:|select\s+"|insert\s+into|update\s+"|delete\s+from|database_url|resend_api_key|admin_password|auth_secret|jwt_secret|cron_secret|saspay_webhook_secret|email_from|supabase\/migrations|\b(28P01|28000|42P01|42703|42501|42883|42704)\b|stack trace|at\s+\S+\s+\(/i;

const GENERIC_SERVER_ERROR = "Une erreur interne est survenue. Veuillez réessayer dans quelques instants.";

const t = initTRPC.context<TrpcContext>().create({
  transformer: superjson,
  errorFormatter({ shape, error }) {
    const rawMessage = shape.message || "";
    const shouldMask =
      SENSITIVE_ERROR_PATTERN.test(rawMessage) ||
      (error.code === "INTERNAL_SERVER_ERROR" && !(error instanceof TRPCError && rawMessage && !SENSITIVE_ERROR_PATTERN.test(rawMessage)));
    return {
      ...shape,
      message: shouldMask ? GENERIC_SERVER_ERROR : rawMessage,
      data: {
        code: shape.data.code,
        httpStatus: shape.data.httpStatus,
        path: shape.data.path,
      },
    };
  },
});

export const router = t.router;
export const publicProcedure = t.procedure;

const requireUser = t.middleware(async opts => {
  const { ctx, next } = opts;

  if (!ctx.user) {
    throw new TRPCError({ code: "UNAUTHORIZED", message: UNAUTHED_ERR_MSG });
  }

  return next({
    ctx: {
      ...ctx,
      user: ctx.user,
    },
  });
});

export const protectedProcedure = t.procedure.use(requireUser);

export const adminProcedure = t.procedure.use(
  t.middleware(async opts => {
    const { ctx, next } = opts;

    if (!ctx.user || ctx.user.role !== "admin" || !ctx.isAdminMfa) {
      throw new TRPCError({ code: "FORBIDDEN", message: NOT_ADMIN_ERR_MSG });
    }

    return next({
      ctx: {
        ...ctx,
        user: ctx.user,
      },
    });
  })
);
