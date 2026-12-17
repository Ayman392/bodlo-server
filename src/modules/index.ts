import { Router } from "express";
import { sendResponse } from "../utils/sendResponse.js";
import { sellerApplicationRoutes } from "./sellerApplications/sellerApplication.routes.js";
import { userRoutes } from "./users/user.routes.js";

const router = Router();

router.get("/health", (_req, res) => {
  sendResponse(res, 200, {
    message: "Bodlo API is healthy",
    data: {
      service: "bodlo-server",
      timestamp: new Date().toISOString(),
    },
  });
});

router.use("/users", userRoutes);
router.use("/seller-applications", sellerApplicationRoutes);

export const apiRoutes = router;
