import { Router } from "express";
import { requireRole, verifyAuth } from "../../middlewares/auth.middleware.js";
import { validateRequest } from "../../middlewares/validateRequest.js";
import {
  applyToBecomeSeller,
  approveSellerApplicationAdmin,
  getMySellerApplications,
  listSellerApplicationsAdmin,
  rejectSellerApplicationAdmin,
  reviewSellerApplicationAdmin,
} from "./sellerApplication.controller.js";
import {
  applicationIdParamSchema,
  createSellerApplicationSchema,
  decisionReasonSchema,
  listSellerApplicationsQuerySchema,
  reviewSellerApplicationSchema,
} from "./sellerApplication.validation.js";

const router = Router();

// Authenticated user routes
router.post(
  "/",
  verifyAuth,
  validateRequest({ body: createSellerApplicationSchema }),
  applyToBecomeSeller
);

router.get("/me", verifyAuth, getMySellerApplications);

// Admin seller application review routes
router.get(
  "/",
  verifyAuth,
  requireRole("admin"),
  validateRequest({ query: listSellerApplicationsQuerySchema }),
  listSellerApplicationsAdmin
);

router.patch(
  "/:id/approve",
  verifyAuth,
  requireRole("admin"),
  validateRequest({ params: applicationIdParamSchema }),
  approveSellerApplicationAdmin
);

router.patch(
  "/:id/reject",
  verifyAuth,
  requireRole("admin"),
  validateRequest({
    params: applicationIdParamSchema,
    body: decisionReasonSchema,
  }),
  rejectSellerApplicationAdmin
);

router.patch(
  "/:id/review",
  verifyAuth,
  requireRole("admin"),
  validateRequest({
    params: applicationIdParamSchema,
    body: reviewSellerApplicationSchema,
  }),
  reviewSellerApplicationAdmin
);

export const sellerApplicationRoutes = router;
