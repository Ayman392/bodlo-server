import { Router } from "express";
import {
  requireApprovedSeller,
  requireRole,
  verifyAuth,
} from "../../middlewares/auth.middleware.js";
import {
  getAdminAnalytics,
  getSellerAnalytics,
  getUserAnalytics,
} from "./analytics.controller.js";

const router = Router();

router.get("/user", verifyAuth, getUserAnalytics);
router.get("/seller", verifyAuth, requireApprovedSeller, getSellerAnalytics);
router.get("/admin", verifyAuth, requireRole("admin"), getAdminAnalytics);

export const analyticsRoutes = router;
