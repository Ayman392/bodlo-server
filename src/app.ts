import { toNodeHandler } from "better-auth/node";
import cookieParser from "cookie-parser";
import cors from "cors";
import express, { type Express } from "express";
import helmet from "helmet";
import morgan from "morgan";
import { getAuth } from "./config/auth.js";
import { connectDB } from "./config/db.js";
import { env } from "./config/env.js";
import { errorHandler } from "./middlewares/errorHandler.js";
import { notFound } from "./middlewares/notFound.js";
import { apiRoutes } from "./modules/index.js";
import { authRoutes } from "./routes/auth.routes.js";

export const app: Express = express();

app.use(
  helmet({
    crossOriginResourcePolicy: { policy: "cross-origin" },
  })
);

app.use(
  cors({
    origin: env.clientUrl,
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
  })
);

app.use(cookieParser());
if (env.nodeEnv !== "test") {
  app.use(morgan("dev"));
}

// Custom JWT auth routes (register/login/logout/me) before BetterAuth catch-all
app.use(
  "/api/auth",
  async (_req, _res, next) => {
    try {
      if (env.mongodbUri) {
        await connectDB();
      }
      next();
    } catch (error) {
      next(error);
    }
  },
  authRoutes
);

// Mount BetterAuth before express.json() so the request body stream stays intact
app.all("/api/auth/{*splat}", async (req, res, next) => {
  try {
    await connectDB();
    const handler = toNodeHandler(getAuth());
    await handler(req, res);
  } catch (error) {
    next(error);
  }
});

app.use(
  express.json({
    limit: "10mb",
    verify: (req, _res, buf) => {
      (req as express.Request & { rawBody?: Buffer }).rawBody = buf;
    },
  })
);
// Parse SSLCommerz form-encoded POST callbacks
app.use(express.urlencoded({ extended: true }));

app.get("/", (_req, res) => {
  res.status(200).json({
    success: true,
    message: "Bodlo Marketplace API is running",
  });
});

// Ensure MongoDB connection is ready for all API endpoints (local + Vercel serverless)
app.use(["/api", "/api/v1"], async (req, _res, next) => {
  if (req.path === "/health") {
    return next();
  }
  try {
    if (env.mongodbUri) {
      await connectDB();
    }
    next();
  } catch (error) {
    next(error);
  }
});

app.use("/api", apiRoutes);
app.use("/api/v1", apiRoutes);

app.use(notFound);
app.use(errorHandler);

export default app;
