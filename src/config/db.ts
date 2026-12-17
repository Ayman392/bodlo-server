import mongoose, { type Mongoose } from "mongoose";
import { env } from "./env.js";

interface MongooseCache {
  conn: Mongoose | null;
  promise: Promise<Mongoose> | null;
}

declare global {
  // eslint-disable-next-line no-var
  var mongooseCache: MongooseCache | undefined;
}

const cached: MongooseCache = globalThis.mongooseCache ?? {
  conn: null,
  promise: null,
};

globalThis.mongooseCache = cached;

export function isPlaceholderMongoUri(uri: string): boolean {
  return (
    !uri ||
    uri.includes("<username>") ||
    uri.includes("<password>") ||
    uri.includes("<cluster>")
  );
}

/**
 * Cached Mongoose connection helper for both long-running servers
 * and Vercel serverless functions.
 */
export async function connectDB(): Promise<Mongoose> {
  if (cached.conn) {
    return cached.conn;
  }

  if (isPlaceholderMongoUri(env.mongodbUri)) {
    throw new Error(
      "MONGODB_URI is missing or still uses placeholder values. Set a real MongoDB URI in bodlo-server/.env."
    );
  }

  if (!cached.promise) {
    cached.promise = mongoose
      .connect(env.mongodbUri, {
        bufferCommands: false,
      })
      .then((mongooseInstance) => mongooseInstance);
  }

  try {
    cached.conn = await cached.promise;
  } catch (error) {
    cached.promise = null;
    throw error;
  }

  return cached.conn;
}
