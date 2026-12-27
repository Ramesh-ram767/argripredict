import express, { type Request, Response, NextFunction } from "express";
import { registerRoutes } from "./routes";
import path from "path";
import { log } from "./vite";
import { createCorsMiddleware, parseAllowedOrigins } from "./security/cors";

const app = express();
const allowedOrigins = parseAllowedOrigins(process.env.FRONTEND_ORIGIN);

// Explicit allowlist CORS (never wildcard with credentials)
app.use(createCorsMiddleware(allowedOrigins));

app.get("/health", (_req, res) => {
  res.json({ status: "Backend running" });
});

app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: false, limit: "10mb" }));

app.use((req, res, next) => {
  const start = Date.now();
  const reqPath = req.path;

  res.on("finish", () => {
    const duration = Date.now() - start;
    if (reqPath.startsWith("/api")) {
      // Log method, path, status, latency ONLY (never log response bodies containing PII/tokens)
      log(`${req.method} ${reqPath} ${res.statusCode} in ${duration}ms`);
    }
  });

  next();
});

(async () => {
  const server = await registerRoutes(app, { allowedOrigins });

  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    const status = err.status || err.statusCode || 500;
    const isProd = process.env.NODE_ENV === "production";
    const message =
      isProd && status >= 500
        ? "Internal Server Error"
        : err.message || "Internal Server Error";

    console.error("[express error]", status, err?.message || err);
    if (!res.headersSent) {
      res.status(status).json({ message });
    }
  });

  // Serve static files from 'client' directory (for local / same-origin fallback)
  app.use(express.static(path.join(process.cwd(), "client")));

  app.get("*", (_req, res) => {
    res.sendFile(path.join(process.cwd(), "client", "index.html"));
  });

  const port = parseInt(process.env.PORT || "5000", 10);
  server.listen(
    {
      port,
      host: "0.0.0.0",
    },
    () => {
      log(`serving on port ${port}`);
    },
  );
})();
