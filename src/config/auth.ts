import { betterAuth } from "better-auth";
import { mongodbAdapter } from "better-auth/adapters/mongodb";
import { jwt } from "better-auth/plugins";
import mongoose from "mongoose";
import { env } from "./env.js";

function createAuth() {
  const client = mongoose.connection.getClient();
  const db = client.db();

  return betterAuth({
    secret: env.betterAuth.secret,
    baseURL: env.betterAuth.url,
    trustedOrigins: [env.clientUrl],
    database: mongodbAdapter(db, {
      usePlural: true,
    }),
    emailAndPassword: {
      enabled: true,
    },
    socialProviders: {
      google: {
        clientId: env.google.clientId,
        clientSecret: env.google.clientSecret,
      },
    },
    user: {
      additionalFields: {
        role: {
          type: "string",
          required: false,
          defaultValue: "user",
          input: false,
        },
        sellerStatus: {
          type: "string",
          required: false,
          input: false,
        },
        profileImage: {
          type: "string",
          required: false,
          defaultValue: "",
        },
        phone: {
          type: "string",
          required: false,
          defaultValue: "",
        },
        address: {
          type: "string",
          required: false,
          defaultValue: "",
        },
        businessName: {
          type: "string",
          required: false,
        },
        businessDescription: {
          type: "string",
          required: false,
        },
        isBanned: {
          type: "boolean",
          required: false,
          defaultValue: false,
          input: false,
        },
      },
    },
    advanced: {
      defaultCookieAttributes: {
        sameSite: env.nodeEnv === "production" ? "none" : "lax",
        secure: env.nodeEnv === "production",
      },
    },
    plugins: [
      jwt({
        jwt: {
          expirationTime: "7d",
          definePayload: ({ user }) => ({
            id: user.id,
            email: user.email,
            name: user.name,
            role: (user.role as string | undefined) ?? "user",
            sellerStatus: (user.sellerStatus as string | undefined) ?? null,
            isBanned: Boolean(user.isBanned),
          }),
        },
      }),
    ],
  });
}

export type BetterAuthInstance = ReturnType<typeof createAuth>;

let cachedAuth: BetterAuthInstance | null = null;

/**
 * Returns a cached BetterAuth instance sharing Mongoose's connected MongoDB client.
 * Call `connectDB()` before invoking `getAuth()`.
 */
export function getAuth(): BetterAuthInstance {
  if (!cachedAuth) {
    if (mongoose.connection.readyState !== 1) {
      throw new Error(
        "MongoDB must be connected via connectDB() before initializing BetterAuth."
      );
    }
    cachedAuth = createAuth();
  }
  return cachedAuth;
}
