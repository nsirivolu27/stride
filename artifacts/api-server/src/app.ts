import express, { type Express, type ErrorRequestHandler } from "express";
import cors from "cors";
import pinoHttp from "pino-http";
import healthRouter from "./routes/health";
import { createActivityRouter } from "./routes/activity";
import { createCompanionRouter } from "./routes/companion";
import { createProviders, type CompanionProviders } from "./lib/providers";
import { logger } from "./lib/logger";

export function createApp(
  providers: CompanionProviders = createProviders(),
  env: NodeJS.ProcessEnv = process.env,
  timeoutMs = 60000,
): Express {
  const app: Express = express();
  app.disable("x-powered-by");
  // Only opt in to forwarding headers for an explicitly configured proxy topology.
  if (env.TRUST_PROXY_HOPS) {
    const hops = Number(env.TRUST_PROXY_HOPS);
    if (!Number.isInteger(hops) || hops < 1)
      throw new Error("TRUST_PROXY_HOPS must be a positive integer");
    app.set("trust proxy", hops);
  }

  app.use(
    pinoHttp({
      logger,
      serializers: {
        req(req) {
          return {
            id: req.id,
            method: req.method,
            url: req.url?.split("?")[0],
          };
        },
        res(res) {
          return {
            statusCode: res.statusCode,
          };
        },
      },
    }),
  );
  const origins = (
    env.CORS_ORIGINS || "http://localhost:8081,http://localhost:3000"
  )
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
  app.use(
    cors({
      // Preserve the managed preview behavior unless an explicit allowlist is set.
      origin: env.REPL_ID && !env.CORS_ORIGINS ? true : origins,
      methods: ["GET", "POST", "OPTIONS"],
    }),
  );
  app.use(express.json({ limit: "12mb" }));
  app.use(express.urlencoded({ extended: true }));

  app.use("/api", healthRouter);
  app.use("/api/activity", createActivityRouter());
  app.use("/api/companion", createCompanionRouter(providers, timeoutMs));

  const errors: ErrorRequestHandler = (err, _req, res, _next) => {
    const tooLarge = err?.type === "entity.too.large";
    const invalidJson = err?.type === "entity.parse.failed";
    res.status(tooLarge ? 413 : invalidJson ? 400 : 500).json({
      error: tooLarge
        ? "Recording or conversation is too large."
        : invalidJson
          ? "Invalid JSON request."
          : "Request could not be completed.",
    });
  };
  app.use(errors);
  return app;
}

export default createApp();
