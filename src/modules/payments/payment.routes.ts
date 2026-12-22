import { Router } from "express";
import { requireRole, verifyAuth } from "../../middlewares/auth.middleware.js";
import { validateRequest } from "../../middlewares/validateRequest.js";
import {
  createCheckoutSession,
  getAdminPayments,
  getMyPayments,
  getPaymentReceipt,
  handleSSLCommerzCancel,
  handleSSLCommerzFail,
  handleSSLCommerzIpn,
  handleSSLCommerzSuccess,
  handleStripeWebhook,
  initSSLCommerzPayment,
  verifyPaymentSession,
} from "./payment.controller.js";
import {
  createCheckoutSessionSchema,
  initSSLCommerzPaymentSchema,
  listPaymentsQuerySchema,
  paymentIdParamSchema,
  verifyPaymentSessionSchema,
} from "./payment.validation.js";

const router = Router();

// Static SSLCommerz Sandbox routes (registered before /:id/receipt)
router.post(
  "/init",
  verifyAuth,
  validateRequest({ body: initSSLCommerzPaymentSchema }),
  initSSLCommerzPayment
);
router.post("/success", handleSSLCommerzSuccess);
router.post("/fail", handleSSLCommerzFail);
router.post("/cancel", handleSSLCommerzCancel);
router.post("/ipn", handleSSLCommerzIpn);

// Legacy Stripe endpoints (retained for compatibility)
router.post("/webhook", handleStripeWebhook);
router.post(
  "/create-checkout-session",
  verifyAuth,
  validateRequest({ body: createCheckoutSessionSchema }),
  createCheckoutSession
);
router.post(
  "/verify-session",
  verifyAuth,
  validateRequest({ body: verifyPaymentSessionSchema }),
  verifyPaymentSession
);

// User payment history (buyer or seller)
router.get(
  "/my",
  verifyAuth,
  validateRequest({ query: listPaymentsQuerySchema }),
  getMyPayments
);

// Admin transactions ledger
router.get(
  "/admin",
  verifyAuth,
  requireRole("admin"),
  validateRequest({ query: listPaymentsQuerySchema }),
  getAdminPayments
);

// Structured payment receipt JSON (buyer, seller, or admin)
router.get(
  "/:id/receipt",
  verifyAuth,
  validateRequest({ params: paymentIdParamSchema }),
  getPaymentReceipt
);

export const paymentRoutes = router;
