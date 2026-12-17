import { Router } from "express";
import { sendResponse } from "../utils/sendResponse.js";

const router = Router();

router.get("/health", (_req, res) => {
  sendResponse(res, 200, {
    message: "Bodlo API v1 is healthy",
    data: {
      service: "bodlo-server",
      timestamp: new Date().toISOString(),
    },
  });
});

// Register feature module routers here as they are built:
// router.use("/listings", listingRoutes);
// router.use("/orders", orderRoutes);
// router.use("/messages", messageRoutes);

export const apiRoutes = router;
