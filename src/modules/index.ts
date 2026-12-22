import { Router } from "express";
import { adminRoutes } from "./admin/admin.routes.js";
import { analyticsRoutes } from "./analytics/analytics.routes.js";
import { assistantRoutes } from "./assistant/assistant.routes.js";
import { categoryRoutes } from "./categories/category.routes.js";
import { listingRoutes } from "./listings/listing.routes.js";
import { messageRoutes } from "./messages/message.routes.js";
import { notificationRoutes } from "./notifications/notification.routes.js";
import { orderRoutes } from "./orders/order.routes.js";
import { paymentRoutes } from "./payments/payment.routes.js";
import { reviewRoutes } from "./reviews/review.routes.js";
import { sellerApplicationRoutes } from "./sellerApplications/sellerApplication.routes.js";
import { userRoutes } from "./users/user.routes.js";

const router = Router();

router.get("/health", (_req, res) => {
  const timestamp = new Date().toISOString();
  res.status(200).json({
    success: true,
    status: "ok",
    service: "bodlo-server",
    message: "Bodlo API is healthy",
    timestamp,
    data: {
      service: "bodlo-server",
      timestamp,
    },
  });
});

router.use("/admin", adminRoutes);
router.use("/users", userRoutes);
router.use("/seller-applications", sellerApplicationRoutes);
router.use("/categories", categoryRoutes);
router.use("/listings", listingRoutes);
router.use("/orders", orderRoutes);
router.use("/payments", paymentRoutes);
router.use("/reviews", reviewRoutes);
router.use("/analytics", analyticsRoutes);
router.use("/assistant", assistantRoutes);
router.use("/ai", assistantRoutes);
router.use("/messages", messageRoutes);
router.use("/notifications", notificationRoutes);

export const apiRoutes = router;
