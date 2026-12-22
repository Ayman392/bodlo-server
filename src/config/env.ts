import "dotenv/config";

export const env = {
  nodeEnv: process.env.NODE_ENV || "development",
  port: Number(process.env.PORT) || 5000,
  serverUrl: process.env.SERVER_URL || "http://localhost:5000",
  clientUrl: process.env.CLIENT_URL || "http://localhost:3000",
  mongodbUri: process.env.MONGODB_URI || "",
  jwtSecret:
    process.env.JWT_SECRET ||
    process.env.BETTER_AUTH_SECRET ||
    "bodlo-dev-jwt-secret-change-me",
  betterAuth: {
    secret: process.env.BETTER_AUTH_SECRET || "",
    url: process.env.BETTER_AUTH_URL || "http://localhost:5000",
  },
  google: {
    clientId: process.env.GOOGLE_CLIENT_ID || "",
    clientSecret: process.env.GOOGLE_CLIENT_SECRET || "",
  },
  sslcommerz: {
    storeId: process.env.SSLC_STORE_ID || "",
    storePasswd: process.env.SSLC_STORE_PASSWD || "",
    isLive: process.env.SSLC_IS_LIVE === "true",
  },
  gemini: {
    apiKey: process.env.GEMINI_API_KEY || "",
  },
  pusher: {
    appId: process.env.PUSHER_APP_ID || "",
    key: process.env.PUSHER_KEY || "",
    secret: process.env.PUSHER_SECRET || "",
    cluster: process.env.PUSHER_CLUSTER || "",
  },
  resend: {
    apiKey: process.env.RESEND_API_KEY || "",
    emailFrom: process.env.EMAIL_FROM || "Bodlo <noreply@bodlo.app>",
  },
} as const;
