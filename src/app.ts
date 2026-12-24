import cookieParser from "cookie-parser";
import cors from "cors";
import express, { type Express } from "express";
import helmet from "helmet";
import morgan from "morgan";
import { connectDB } from "./config/db.js";
import { env } from "./config/env.js";
import { errorHandler } from "./middlewares/errorHandler.js";
import { notFound } from "./middlewares/notFound.js";
import { globalApiLimiter } from "./middlewares/rateLimiter.js";
import { apiRoutes } from "./modules/index.js";

export const app: Express = express();

app.set("trust proxy", 1);

app.use(
  helmet({
    crossOriginResourcePolicy: { policy: "cross-origin" },
  })
);

const allowedOrigins = env.clientUrl
  .split(",")
  .map((u) => u.trim().replace(/\/+$/, ""))
  .filter(Boolean);

app.use(
  cors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.includes(origin.replace(/\/+$/, ""))) {
        callback(null, true);
        return;
      }
      callback(null, false);
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
  })
);

app.use(cookieParser());
if (env.nodeEnv !== "test") {
  app.use(morgan("dev"));
}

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

app.use(["/api", "/api/v1"], globalApiLimiter);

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
