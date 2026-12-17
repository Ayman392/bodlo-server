import { Router } from "express";
import { requireRole, verifyAuth } from "../../middlewares/auth.middleware.js";
import { validateRequest } from "../../middlewares/validateRequest.js";
import {
  createReview,
  deleteReviewAdmin,
  getMyReviews,
  getSellerReviews,
  listReviewsAdmin,
} from "./review.controller.js";
import {
  createReviewSchema,
  listReviewsQuerySchema,
  reviewIdParamSchema,
  sellerIdParamSchema,
} from "./review.validation.js";

const router = Router();

// Buyer creates a verified review for a delivered order
router.post(
  "/",
  verifyAuth,
  validateRequest({ body: createReviewSchema }),
  createReview
);

// Authenticated user's own reviews (written or received via ?scope=received)
router.get(
  "/my",
  verifyAuth,
  validateRequest({ query: listReviewsQuerySchema }),
  getMyReviews
);

// Public seller reviews + average rating summary
router.get(
  "/seller/:sellerId",
  validateRequest({
    params: sellerIdParamSchema,
    query: listReviewsQuerySchema,
  }),
  getSellerReviews
);

// Admin moderation
router.get(
  "/admin",
  verifyAuth,
  requireRole("admin"),
  validateRequest({ query: listReviewsQuerySchema }),
  listReviewsAdmin
);

router.delete(
  "/:id",
  verifyAuth,
  requireRole("admin"),
  validateRequest({ params: reviewIdParamSchema }),
  deleteReviewAdmin
);

export const reviewRoutes = router;
