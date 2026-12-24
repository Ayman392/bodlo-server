import { Router } from "express";
import { requireRole, verifyAuth } from "../../middlewares/auth.middleware.js";
import { validateRequest } from "../../middlewares/validateRequest.js";
import {
  createReview,
  deleteReviewAdmin,
  getFeaturedReviews,
  getListingReviews,
  getMyReviews,
  getSellerReviews,
  listReviewsAdmin,
} from "./review.controller.js";
import {
  createReviewSchema,
  listingIdParamSchema,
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

// Public featured reviews for homepage testimonials
router.get("/featured", getFeaturedReviews);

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

// Public listing reviews + average rating summary
router.get(
  "/listing/:listingId",
  validateRequest({
    params: listingIdParamSchema,
    query: listReviewsQuerySchema,
  }),
  getListingReviews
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
