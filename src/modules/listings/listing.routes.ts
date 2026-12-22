import { Router } from "express";
import {
  requireApprovedSeller,
  requireRole,
  verifyAuth,
} from "../../middlewares/auth.middleware.js";
import { validateRequest } from "../../middlewares/validateRequest.js";
import {
  approveListingAdmin,
  createListingSeller,
  deleteListingSeller,
  featureListingAdmin,
  getFeaturedListings,
  getListingById,
  getMyListingsSeller,
  getPublicListings,
  listListingsAdmin,
  moderateListingAdmin,
  rejectListingAdmin,
  removeListingAdmin,
  updateListingSeller,
} from "./listing.controller.js";
import {
  adminListListingsQuerySchema,
  createListingSchema,
  featureListingSchema,
  listingIdParamSchema,
  listingReasonSchema,
  listListingsQuerySchema,
  moderateListingSchema,
  updateListingSchema,
} from "./listing.validation.js";

const router = Router();

// Public discovery (static routes registered before /:id)
router.get(
  "/",
  validateRequest({ query: listListingsQuerySchema }),
  getPublicListings
);
router.get("/featured", getFeaturedListings);

// Seller dashboard listings
router.get("/mine", verifyAuth, requireApprovedSeller, getMyListingsSeller);
router.get("/my", verifyAuth, requireApprovedSeller, getMyListingsSeller);

// Admin moderation list
router.get(
  "/admin/all",
  verifyAuth,
  requireRole("admin"),
  validateRequest({ query: adminListListingsQuerySchema }),
  listListingsAdmin
);
router.get(
  "/admin",
  verifyAuth,
  requireRole("admin"),
  validateRequest({ query: adminListListingsQuerySchema }),
  listListingsAdmin
);

// Public single listing detail (increments views, attaches sellerStats)
router.get(
  "/:id",
  validateRequest({ params: listingIdParamSchema }),
  getListingById
);

// Approved seller create
router.post(
  "/",
  verifyAuth,
  requireApprovedSeller,
  validateRequest({ body: createListingSchema }),
  createListingSeller
);

// Owner (approved seller) or admin update / delete
router.patch(
  "/:id",
  verifyAuth,
  validateRequest({
    params: listingIdParamSchema,
    body: updateListingSchema,
  }),
  updateListingSeller
);

router.delete(
  "/:id",
  verifyAuth,
  validateRequest({ params: listingIdParamSchema }),
  deleteListingSeller
);

// Admin moderation actions
router.patch(
  "/:id/moderate",
  verifyAuth,
  requireRole("admin"),
  validateRequest({
    params: listingIdParamSchema,
    body: moderateListingSchema,
  }),
  moderateListingAdmin
);

router.patch(
  "/:id/approve",
  verifyAuth,
  requireRole("admin"),
  validateRequest({ params: listingIdParamSchema }),
  approveListingAdmin
);

router.patch(
  "/:id/reject",
  verifyAuth,
  requireRole("admin"),
  validateRequest({
    params: listingIdParamSchema,
    body: listingReasonSchema,
  }),
  rejectListingAdmin
);

router.patch(
  "/:id/feature",
  verifyAuth,
  requireRole("admin"),
  validateRequest({
    params: listingIdParamSchema,
    body: featureListingSchema,
  }),
  featureListingAdmin
);

router.delete(
  "/:id/admin",
  verifyAuth,
  requireRole("admin"),
  validateRequest({
    params: listingIdParamSchema,
    body: listingReasonSchema,
  }),
  removeListingAdmin
);

export const listingRoutes = router;
