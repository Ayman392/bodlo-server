import { Router } from "express";
import { verifyAuth } from "../../middlewares/auth.middleware.js";
import { validateRequest } from "../../middlewares/validateRequest.js";
import {
  getMyNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from "./notification.controller.js";
import {
  listNotificationsQuerySchema,
  notificationIdParamSchema,
} from "./notification.validation.js";

const router = Router();

router.get(
  "/",
  verifyAuth,
  validateRequest({ query: listNotificationsQuerySchema }),
  getMyNotifications
);

router.patch("/read-all", verifyAuth, markAllNotificationsRead);

router.patch(
  "/:id/read",
  verifyAuth,
  validateRequest({ params: notificationIdParamSchema }),
  markNotificationRead
);

export const notificationRoutes = router;
