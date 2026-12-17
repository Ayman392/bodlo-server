import { Router } from "express";
import { requireRole, verifyAuth } from "../../middlewares/auth.middleware.js";
import { validateRequest } from "../../middlewares/validateRequest.js";
import {
  createCheckoutSession,
  getAdminPayments,
  getMyPayments,
  handleStripeWebhook,
  verifyPaymentSession,
} from "./payment.controller.js";
import {
  createCheckoutSessionSchema,
  listPaymentsQuerySchema,
  verifyPaymentSessionSchema,
} from "./payment.validation.js";

const router = Router();

// Stripe Webhook (authenticated via Stripe-Signature header + rawBody)
router.post("/webhook", handleStripeWebhook);

// Buyer creates Stripe Checkout Session for an unpaid order
router.post(
  "/create-checkout-session",
  verifyAuth,
  validateRequest({ body: createCheckoutSessionSchema }),
  createCheckoutSession
);

// Server-side verification fallback/confirmation using Stripe session ID
router.post(
  "/verify-session",
  verifyAuth,
  validateRequest({ body: verifyPaymentSessionSchema }),
  verifyPaymentSession
);

// Buyer payment history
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

export const paymentRoutes = router;
