import { Router } from "express";
import {
  requireApprovedSeller,
  requireRole,
  verifyAuth,
} from "../../middlewares/auth.middleware.js";
import { validateRequest } from "../../middlewares/validateRequest.js";
import {
  createOrder,
  deliverOrderBuyer,
  getAdminOrders,
  getBuyerOrders,
  getOrderById,
  getSellerPurchaseOrders,
  getSellerSalesOrders,
  shipOrderSeller,
  updateOrderStatusAdmin,
  updateOrderStatusByRole,
} from "./order.controller.js";
import {
  adminOrderStatusSchema,
  createOrderSchema,
  listOrdersQuerySchema,
  orderIdParamSchema,
  updateOrderStatusSchema,
} from "./order.validation.js";

const router = Router();

// Buyer creates order (server pulls authoritative listing price from DB)
router.post(
  "/",
  verifyAuth,
  validateRequest({ body: createOrderSchema }),
  createOrder
);

// Role-scoped order lists (static routes registered before /:id)
router.get(
  "/buyer",
  verifyAuth,
  validateRequest({ query: listOrdersQuerySchema }),
  getBuyerOrders
);

router.get(
  "/seller",
  verifyAuth,
  requireApprovedSeller,
  validateRequest({ query: listOrdersQuerySchema }),
  getSellerSalesOrders
);

router.get(
  "/seller/sales",
  verifyAuth,
  requireApprovedSeller,
  validateRequest({ query: listOrdersQuerySchema }),
  getSellerSalesOrders
);

router.get(
  "/seller/purchases",
  verifyAuth,
  requireApprovedSeller,
  validateRequest({ query: listOrdersQuerySchema }),
  getSellerPurchaseOrders
);

router.get(
  "/admin/all",
  verifyAuth,
  requireRole("admin"),
  validateRequest({ query: listOrdersQuerySchema }),
  getAdminOrders
);

router.get(
  "/admin",
  verifyAuth,
  requireRole("admin"),
  validateRequest({ query: listOrdersQuerySchema }),
  getAdminOrders
);

// Single order detail (buyer, seller, or admin)
router.get(
  "/:id",
  verifyAuth,
  validateRequest({ params: orderIdParamSchema }),
  getOrderById
);

// Role-specific order status transitions
router.patch(
  "/:id/ship",
  verifyAuth,
  requireApprovedSeller,
  validateRequest({ params: orderIdParamSchema }),
  shipOrderSeller
);

router.patch(
  "/:id/deliver",
  verifyAuth,
  validateRequest({ params: orderIdParamSchema }),
  deliverOrderBuyer
);

router.patch(
  "/:id/admin-status",
  verifyAuth,
  requireRole("admin"),
  validateRequest({
    params: orderIdParamSchema,
    body: adminOrderStatusSchema,
  }),
  updateOrderStatusAdmin
);

router.patch(
  "/:id/status",
  verifyAuth,
  validateRequest({
    params: orderIdParamSchema,
    body: updateOrderStatusSchema,
  }),
  updateOrderStatusByRole
);

export const orderRoutes = router;
