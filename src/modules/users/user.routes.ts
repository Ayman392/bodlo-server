import { Router } from "express";
import { requireRole, verifyAuth } from "../../middlewares/auth.middleware.js";
import { validateRequest } from "../../middlewares/validateRequest.js";
import {
  getMyProfile,
  getMyWishlist,
  listUsersAdmin,
  promoteUserToSellerAdmin,
  toggleBanUserAdmin,
  toggleWishlist,
  updateMyProfile,
  updateUserRoleAdmin,
} from "./user.controller.js";
import {
  banUserSchema,
  listingIdParamSchema,
  listUsersQuerySchema,
  promoteUserSchema,
  updateProfileSchema,
  updateUserRoleSchema,
  userIdParamSchema,
} from "./user.validation.js";

const router = Router();

// Authenticated user self-service routes
router.get("/me", verifyAuth, getMyProfile);
router.patch(
  "/me",
  verifyAuth,
  validateRequest({ body: updateProfileSchema }),
  updateMyProfile
);
router.patch(
  "/profile",
  verifyAuth,
  validateRequest({ body: updateProfileSchema }),
  updateMyProfile
);

// Wishlist routes
router.get("/wishlist", verifyAuth, getMyWishlist);
router.post(
  "/wishlist/:listingId",
  verifyAuth,
  validateRequest({ params: listingIdParamSchema }),
  toggleWishlist
);

// Admin user management routes
router.get(
  "/",
  verifyAuth,
  requireRole("admin"),
  validateRequest({ query: listUsersQuerySchema }),
  listUsersAdmin
);

router.patch(
  "/:id/ban",
  verifyAuth,
  requireRole("admin"),
  validateRequest({ params: userIdParamSchema, body: banUserSchema }),
  toggleBanUserAdmin
);

router.patch(
  "/:id/promote",
  verifyAuth,
  requireRole("admin"),
  validateRequest({ params: userIdParamSchema, body: promoteUserSchema }),
  promoteUserToSellerAdmin
);

router.patch(
  "/:id/role",
  verifyAuth,
  requireRole("admin"),
  validateRequest({ params: userIdParamSchema, body: updateUserRoleSchema }),
  updateUserRoleAdmin
);

export const userRoutes = router;
