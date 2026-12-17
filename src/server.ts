import { app } from "./app.js";
import { connectDB, isPlaceholderMongoUri } from "./config/db.js";
import { env } from "./config/env.js";

async function startServer(): Promise<void> {
  if (!isPlaceholderMongoUri(env.mongodbUri)) {
    await connectDB();
    console.log("Connected to MongoDB");
  } else {
    console.warn(
      "MONGODB_URI is not configured yet (placeholder detected) — starting Express server without DB connection. Fill in bodlo-server/.env and save to connect."
    );
  }

  app.listen(env.port, () => {
    console.log(`Bodlo server listening on http://localhost:${env.port}`);
  });
}

startServer().catch((error) => {
  console.error("Failed to start server:", error);
  process.exit(1);
});
