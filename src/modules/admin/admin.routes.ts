import { Router } from "express";
import { requireRole, verifyAuth } from "../../middlewares/auth.middleware.js";
import { validateRequest } from "../../middlewares/validateRequest.js";
import { deleteCategoryAdmin } from "../categories/category.controller.js";
import { categoryIdParamSchema } from "../categories/category.validation.js";
import {
  deleteAdminReview,
  getAdminReviews,
  getAdminSellerDetails,
  getAdminSellers,
  getAdminTransactions,
  getAdminUserOrders,
  getAdminUsers,
  promoteAdminUserToSeller,
  toggleAdminBanUser,
} from "./admin.controller.js";
import {
  adminBanUserBodySchema,
  adminListReviewsQuerySchema,
  adminListSellersQuerySchema,
  adminListTransactionsQuerySchema,
  adminListUsersQuerySchema,
  adminPromoteUserBodySchema,
  adminReviewIdParamSchema,
  adminSellerDetailsQuerySchema,
  adminSellerIdParamSchema,
  adminUserIdParamSchema,
} from "./admin.validation.js";

const router = Router();

router.use(verifyAuth, requireRole("admin"));

// Users management
router.get(
  "/users",
  validateRequest({ query: adminListUsersQuerySchema }),
  getAdminUsers
);
router.get(
  "/users/:id/orders",
  validateRequest({ params: adminUserIdParamSchema }),
  getAdminUserOrders
);
router.patch(
  "/users/:id/ban",
  validateRequest({
    params: adminUserIdParamSchema,
    body: adminBanUserBodySchema,
  }),
  toggleAdminBanUser
);
router.patch(
  "/users/:id/promote",
  validateRequest({
    params: adminUserIdParamSchema,
    body: adminPromoteUserBodySchema,
  }),
  promoteAdminUserToSeller
);

// Sellers management
router.get(
  "/sellers",
  validateRequest({ query: adminListSellersQuerySchema }),
  getAdminSellers
);
router.get(
  "/sellers/:id",
  validateRequest({
    params: adminSellerIdParamSchema,
    query: adminSellerDetailsQuerySchema,
  }),
  getAdminSellerDetails
);

// Transactions ledger & summary
router.get(
  "/transactions",
  validateRequest({ query: adminListTransactionsQuerySchema }),
  getAdminTransactions
);

// Reviews moderation
router.get(
  "/reviews",
  validateRequest({ query: adminListReviewsQuerySchema }),
  getAdminReviews
);
router.delete(
  "/reviews/:id",
  validateRequest({ params: adminReviewIdParamSchema }),
  deleteAdminReview
);

// Category deletion guard alias (matches DELETE /api/categories/:id)
router.delete(
  "/categories/:id",
  validateRequest({ params: categoryIdParamSchema }),
  deleteCategoryAdmin
);

export const adminRoutes = router;
