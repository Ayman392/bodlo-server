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
  getListingById,
  getMyListingsSeller,
  getPublicListings,
  listListingsAdmin,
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
  updateListingSchema,
} from "./listing.validation.js";

const router = Router();

// Public browse with search, filter, sort & pagination
router.get(
  "/",
  validateRequest({ query: listListingsQuerySchema }),
  getPublicListings
);

// Seller dashboard listings
router.get("/my", verifyAuth, requireApprovedSeller, getMyListingsSeller);

// Admin moderation list
router.get(
  "/admin",
  verifyAuth,
  requireRole("admin"),
  validateRequest({ query: adminListListingsQuerySchema }),
  listListingsAdmin
);

// Public single listing detail (increments views)
router.get(
  "/:id",
  validateRequest({ params: listingIdParamSchema }),
  getListingById
);

// Approved seller CRUD
router.post(
  "/",
  verifyAuth,
  requireApprovedSeller,
  validateRequest({ body: createListingSchema }),
  createListingSeller
);

router.patch(
  "/:id",
  verifyAuth,
  requireApprovedSeller,
  validateRequest({
    params: listingIdParamSchema,
    body: updateListingSchema,
  }),
  updateListingSeller
);

router.delete(
  "/:id",
  verifyAuth,
  requireApprovedSeller,
  validateRequest({ params: listingIdParamSchema }),
  deleteListingSeller
);

// Admin moderation actions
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
