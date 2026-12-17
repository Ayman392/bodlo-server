import { app } from "./app.js";
import { connectDB } from "./config/db.js";
import { env } from "./config/env.js";

async function startServer(): Promise<void> {
  if (env.mongodbUri) {
    await connectDB();
    console.log("Connected to MongoDB");
  } else {
    console.warn("MONGODB_URI not set — starting server without DB connection");
  }

  app.listen(env.port, () => {
    console.log(`Bodlo server listening on http://localhost:${env.port}`);
  });
}

startServer().catch((error) => {
  console.error("Failed to start server:", error);
  process.exit(1);
});
