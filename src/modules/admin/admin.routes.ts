import { Router } from "express";
import { requireRole, verifyAuth } from "../../middlewares/auth.middleware.js";
import { validateRequest } from "../../middlewares/validateRequest.js";
import {
  deleteAdminReview,
  getAdminReviews,
  getAdminTransactions,
  getAdminUserOrders,
  getAdminUsers,
  promoteAdminUserToSeller,
  toggleAdminBanUser,
} from "./admin.controller.js";
import {
  adminBanUserBodySchema,
  adminListReviewsQuerySchema,
  adminListTransactionsQuerySchema,
  adminListUsersQuerySchema,
  adminPromoteUserBodySchema,
  adminReviewIdParamSchema,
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

export const adminRoutes = router;
