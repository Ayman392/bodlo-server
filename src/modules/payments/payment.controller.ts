import crypto from "crypto";
import type { Request, Response } from "express";
import { Types } from "mongoose";
import Stripe from "stripe";
import { env } from "../../config/env.js";
import {
  sendNewSaleEmail,
  sendOrderConfirmationEmail,
} from "../../services/email.service.js";
import {
  initSSLCommerzSession,
  validateSSLCommerzPayment,
} from "../../services/sslcommerz.service.js";
import { AppError } from "../../utils/AppError.js";
import { catchAsync } from "../../utils/catchAsync.js";
import { sendOrderPaymentConfirmationEmails } from "../../utils/email.js";
import { createNotification } from "../../utils/notification.js";
import { sendResponse } from "../../utils/sendResponse.js";
import { Listing } from "../listings/listing.model.js";
import { Order } from "../orders/order.model.js";
import { User } from "../users/user.model.js";
import { Payment } from "./payment.model.js";
import { listPaymentsQuerySchema } from "./payment.validation.js";

let stripeClient: Stripe | null = null;

function getStripe(): Stripe {
  const secretKey = process.env.STRIPE_SECRET_KEY;
  if (!secretKey) {
    throw new AppError(500, "STRIPE_SECRET_KEY is not configured on the server");
  }
  if (!stripeClient) {
    stripeClient = new Stripe(secretKey);
  }
  return stripeClient;
}

/**
 * Idempotently finalizes a paid Stripe Checkout Session:
 * - Creates a unique Payment record (`transactionId`)
 * - Updates Order (`paymentStatus: 'paid'`, `status: 'confirmed'`)
 * - Marks Listing as `sold` and cancels competing unpaid orders
 * - Sends Bodlo Resend emails & saves in-app notifications for buyer and seller
 */
async function finalizePaidCheckoutSession(session: Stripe.Checkout.Session) {
  if (session.payment_status !== "paid") {
    throw new AppError(400, "Stripe Checkout session is not paid");
  }

  const orderId = session.metadata?.orderId;
  if (!orderId) {
    throw new AppError(400, "Stripe session is missing orderId metadata");
  }

  const order = await Order.findById(orderId);
  if (!order) {
    throw new AppError(404, "Order associated with Stripe session not found");
  }

  const transactionId =
    typeof session.payment_intent === "string"
      ? session.payment_intent
      : session.payment_intent?.id || session.id;

  // Idempotency guard: avoid duplicate payments or emails if webhook & verify endpoint both fire
  const existingPayment = await Payment.findOne({
    $or: [{ transactionId }, { orderId: order._id, status: "paid" }],
  });

  if (existingPayment) {
    if (order.paymentStatus !== "paid" || order.status === "pending") {
      order.paymentStatus = "paid";
      if (order.status === "pending") order.status = "confirmed";
      await order.save();
    }
    await Listing.updateOne(
      { _id: order.listingId, status: { $ne: "sold" } },
      { $set: { status: "sold" } }
    );
    return { order, payment: existingPayment, alreadyProcessed: true };
  }

  const paidAmount =
    typeof session.amount_total === "number"
      ? session.amount_total / 100
      : order.amount;

  const payment = await Payment.create({
    orderId: order._id,
    transactionId,
    amount: paidAmount,
    method: "stripe",
    status: "paid",
    gatewayResponse: {
      sessionId: session.id,
      paymentIntentId:
        typeof session.payment_intent === "string"
          ? session.payment_intent
          : session.payment_intent?.id ?? null,
      paymentStatus: session.payment_status,
      currency: session.currency,
      customerEmail: session.customer_details?.email ?? null,
    },
  });

  order.paymentStatus = "paid";
  order.status = "confirmed";
  await order.save();

  await Listing.findByIdAndUpdate(order.listingId, {
    $set: { status: "sold" },
  });

  // Cancel competing unpaid pending orders for this now-sold listing
  await Order.updateMany(
    {
      listingId: order.listingId,
      _id: { $ne: order._id },
      paymentStatus: "unpaid",
      status: "pending",
    },
    { $set: { status: "cancelled" } }
  );

  const [buyer, seller, listing] = await Promise.all([
    User.findById(order.buyerId).select("name email").lean(),
    User.findById(order.sellerId).select("name email").lean(),
    Listing.findById(order.listingId).select("title").lean(),
  ]);

  const listingTitle = listing?.title ?? "Bodlo Marketplace Item";

  await Promise.all([
    createNotification({
      userId: order.buyerId,
      type: "order_confirmed",
      message: `Payment confirmed for "${listingTitle}" ($${paidAmount.toFixed(2)}). Your order is now confirmed!`,
    }),
    createNotification({
      userId: order.sellerId,
      type: "new_sale",
      message: `Your listing "${listingTitle}" was sold for $${paidAmount.toFixed(2)}! Please ship the order soon.`,
    }),
  ]);

  if (buyer && seller) {
    await sendOrderPaymentConfirmationEmails({
      buyer,
      seller,
      orderId: order._id.toString(),
      listingTitle,
      amount: paidAmount,
      transactionId,
      shippingAddress: order.shippingAddress,
    });
  }

  return { order, payment, alreadyProcessed: false };
}

export const createCheckoutSession = catchAsync(
  async (req: Request, res: Response) => {
    const { orderId } = req.body as { orderId: string };
    const buyerId = req.user!.id;

    const order = await Order.findById(orderId);
    if (!order) {
      throw new AppError(404, "Order not found");
    }

    if (order.buyerId.toString() !== buyerId) {
      throw new AppError(403, "You can only initiate payment for your own order");
    }

    if (order.paymentStatus === "paid") {
      throw new AppError(409, "This order has already been paid");
    }

    if (order.status === "cancelled" || order.status === "refunded") {
      throw new AppError(
        400,
        `Cannot pay for an order with status "${order.status}"`
      );
    }

    const existingPaidRecord = await Payment.exists({
      orderId: order._id,
      status: "paid",
    });
    if (existingPaidRecord) {
      throw new AppError(409, "A paid transaction already exists for this order");
    }

    const listing = await Listing.findById(order.listingId).lean();
    if (!listing) {
      throw new AppError(404, "Listing for this order no longer exists");
    }

    if (listing.status === "sold") {
      throw new AppError(409, "This listing has already been sold");
    }

    if (listing.status !== "approved" && listing.status !== "active") {
      throw new AppError(400, "This listing is no longer available for purchase");
    }

    const unitAmountCents = Math.round(order.amount * 100);
    if (unitAmountCents <= 0) {
      throw new AppError(400, "Order amount must be greater than zero for Stripe Checkout");
    }

    const stripe = getStripe();

    const validImages = (listing.images ?? [])
      .filter((img) => /^https?:\/\//i.test(img))
      .slice(0, 1);

    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      customer_email: req.user!.email,
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: "usd",
            unit_amount: unitAmountCents,
            product_data: {
              name: listing.title,
              description: listing.description.slice(0, 300),
              ...(validImages.length > 0 ? { images: validImages } : {}),
            },
          },
        },
      ],
      metadata: {
        orderId: order._id.toString(),
        listingId: listing._id.toString(),
        buyerId: order.buyerId.toString(),
        sellerId: order.sellerId.toString(),
      },
      success_url: `${env.clientUrl}/payment/success?session_id={CHECKOUT_SESSION_ID}&orderId=${order._id.toString()}`,
      cancel_url: `${env.clientUrl}/payment/cancel?orderId=${order._id.toString()}`,
    });

    sendResponse(res, 200, {
      message: "Stripe checkout session created successfully",
      data: {
        sessionId: session.id,
        url: session.url,
        orderId: order._id,
        amount: order.amount,
      },
    });
  }
);

export const handleStripeWebhook = catchAsync(
  async (req: Request, res: Response) => {
    const signature = req.headers["stripe-signature"];
    if (!signature || typeof signature !== "string") {
      throw new AppError(400, "Missing stripe-signature header");
    }

    const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
    if (!webhookSecret) {
      throw new AppError(
        500,
        "STRIPE_WEBHOOK_SECRET is not configured on the server"
      );
    }

    const rawBody =
      Buffer.isBuffer(req.body)
        ? req.body
        : (req as Request & { rawBody?: Buffer }).rawBody;

    if (!rawBody) {
      throw new AppError(400, "Raw request body unavailable for Stripe webhook verification");
    }

    const stripe = getStripe();

    let event: Stripe.Event;
    try {
      event = stripe.webhooks.constructEvent(
        rawBody,
        signature,
        webhookSecret
      );
    } catch (error) {
      throw new AppError(
        400,
        `Invalid Stripe webhook signature: ${error instanceof Error ? error.message : "verification failed"}`
      );
    }

    switch (event.type) {
      case "checkout.session.completed":
      case "checkout.session.async_payment_succeeded": {
        const session = event.data.object as Stripe.Checkout.Session;
        if (session.payment_status === "paid") {
          await finalizePaidCheckoutSession(session);
        }
        break;
      }
      case "checkout.session.async_payment_failed":
      case "checkout.session.expired": {
        const session = event.data.object as Stripe.Checkout.Session;
        const orderId = session.metadata?.orderId;
        if (orderId) {
          await Order.updateOne(
            { _id: orderId, paymentStatus: "unpaid" },
            { $set: { paymentStatus: "failed" } }
          );
        }
        break;
      }
      default:
        break;
    }

    res.status(200).json({ received: true });
  }
);

export const verifyPaymentSession = catchAsync(
  async (req: Request, res: Response) => {
    const { sessionId } = req.body as { sessionId: string };
    const stripe = getStripe();

    const session = await stripe.checkout.sessions.retrieve(sessionId);

    if (!session) {
      throw new AppError(404, "Stripe checkout session not found");
    }

    const buyerId = session.metadata?.buyerId;
    if (req.user!.role !== "admin" && buyerId !== req.user!.id) {
      throw new AppError(
        403,
        "You are not authorized to verify this checkout session"
      );
    }

    if (session.payment_status !== "paid") {
      throw new AppError(
        400,
        `Payment not completed (status: ${session.payment_status})`
      );
    }

    const { order, payment, alreadyProcessed } =
      await finalizePaidCheckoutSession(session);

    sendResponse(res, 200, {
      message: alreadyProcessed
        ? "Payment already verified and recorded"
        : "Payment verified and order confirmed successfully",
      data: {
        order,
        payment,
      },
    });
  }
);

export const getMyPayments = catchAsync(async (req: Request, res: Response) => {
  const { status, method, page, limit } = listPaymentsQuerySchema.parse(
    req.query
  );

  const relatedOrders = await Order.find({
    $or: [{ buyerId: req.user!.id }, { sellerId: req.user!.id }],
  })
    .select("_id")
    .lean();
  const orderIds = relatedOrders.map((o) => o._id);

  const filter: Record<string, unknown> = {
    $or: [
      { orderId: { $in: orderIds } },
      { buyerId: req.user!.id },
      { sellerId: req.user!.id },
    ],
  };
  if (status) filter.status = status;
  if (method) filter.method = method;

  const skip = (page - 1) * limit;

  const [payments, total] = await Promise.all([
    Payment.find(filter)
      .select("-gatewayResponse")
      .populate({
        path: "orderId",
        populate: [
          { path: "listingId", select: "title images price" },
          { path: "buyerId", select: "name email" },
          { path: "sellerId", select: "name businessName" },
        ],
      })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    Payment.countDocuments(filter),
  ]);

  sendResponse(res, 200, {
    message: "User payment history fetched successfully",
    meta: {
      total,
      totalPages: Math.ceil(total / limit),
      currentPage: page,
      limit,
    },
    data: payments,
  });
});

/* ---------------- SSLCommerz Sandbox Workflow ---------------- */

export async function finalizeVerifiedPayment(tranId: string, valId: string) {
  const payment = await Payment.findOne({ transactionId: tranId });
  if (!payment) {
    throw new AppError(404, `Payment record not found for tran_id "${tranId}"`);
  }

  // Idempotency guard
  if (payment.status === "succeeded" || payment.status === "paid") {
    const order = await Order.findById(payment.orderId);
    return { payment, order, alreadyProcessed: true };
  }

  const validation = await validateSSLCommerzPayment(valId);
  const statusUpper = String(validation.status || "").toUpperCase();

  if (statusUpper !== "VALID" && statusUpper !== "VALIDATED") {
    throw new AppError(400, "SSLCommerz validation returned non-valid status");
  }

  if (validation.tran_id !== tranId) {
    throw new AppError(400, "Transaction ID mismatch during SSLCommerz validation");
  }

  if (String(validation.currency || "").toUpperCase() !== "BDT") {
    throw new AppError(400, "Payment currency mismatch (expected BDT)");
  }

  const validatedAmount = Number(validation.amount);
  if (!Number.isFinite(validatedAmount) || Math.abs(validatedAmount - payment.amount) >= 1) {
    throw new AppError(400, "Payment amount mismatch during SSLCommerz validation");
  }

  payment.status = "succeeded";
  payment.valId = valId;
  payment.bankTranId = validation.bank_tran_id;
  payment.cardType = validation.card_type;
  payment.paidAt = new Date();
  payment.gatewayResponse = validation as Record<string, unknown>;
  await payment.save();

  const order = await Order.findById(payment.orderId);
  if (order) {
    order.paymentStatus = "paid";
    if (order.status === "pending") {
      order.status = "confirmed";
    }
    await order.save();

    await Listing.updateOne(
      { _id: order.listingId },
      { $set: { status: "sold" } }
    );

    await Order.updateMany(
      {
        listingId: order.listingId,
        _id: { $ne: order._id },
        paymentStatus: "unpaid",
      },
      { $set: { status: "cancelled" } }
    );

    const [buyer, seller, listing] = await Promise.all([
      User.findById(order.buyerId).select("name email").lean(),
      User.findById(order.sellerId).select("name email").lean(),
      Listing.findById(order.listingId).select("title").lean(),
    ]);

    const listingTitle = listing?.title ?? "your Bodlo item";

    await Promise.all([
      createNotification({
        userId: order.buyerId,
        type: "payment_confirmed",
        title: "Payment Confirmed",
        href: "/dashboard/user/orders",
        message: `Your payment of ৳${payment.amount.toLocaleString("en-BD")} for "${listingTitle}" is confirmed.`,
      }),
      createNotification({
        userId: order.sellerId,
        type: "item_sold",
        title: "Item Sold!",
        href: "/dashboard/seller/orders",
        message: `"${listingTitle}" has been sold and paid (৳${payment.amount.toLocaleString("en-BD")}). Please prepare to ship.`,
      }),
    ]);

    if (buyer && seller) {
      await Promise.all([
        sendOrderConfirmationEmail(buyer.email, buyer.name, {
          receiptNumber: payment.receiptNumber || payment.transactionId,
          listingTitle,
          amount: payment.amount,
          transactionId: payment.transactionId,
        }),
        sendNewSaleEmail(seller.email, seller.name, {
          listingTitle,
          amount: payment.amount,
          buyerName: buyer.name,
        }),
      ]);
    }
  }

  return { payment, order, alreadyProcessed: false };
}

export const initSSLCommerzPayment = catchAsync(
  async (req: Request, res: Response) => {
    const { orderId } = req.body as { orderId: string };

    const order = await Order.findById(orderId);
    if (!order) {
      throw new AppError(404, "Order not found");
    }

    if (order.buyerId.toString() !== req.user!.id) {
      throw new AppError(403, "Only the buyer of this order can pay for it");
    }

    const [listing, buyer, existingPaid] = await Promise.all([
      Listing.findById(order.listingId).populate("categoryId", "name").lean(),
      User.findById(order.buyerId).select("name email phone address location").lean(),
      Payment.exists({
        orderId: order._id,
        status: { $in: ["succeeded", "paid"] },
      }),
    ]);

    if (!listing) {
      throw new AppError(404, "Associated listing not found");
    }

    if (order.paymentStatus === "paid" || existingPaid) {
      throw new AppError(409, "This order has already been paid");
    }

    if (listing.status === "sold") {
      throw new AppError(409, "This listing has already been sold");
    }

    const transactionId = `BODLO-${Date.now()}-${crypto
      .randomBytes(4)
      .toString("hex")
      .toUpperCase()}`;
    const receiptNumber = `RCPT-${Date.now()}-${crypto
      .randomBytes(3)
      .toString("hex")
      .toUpperCase()}`;

    const payment = await Payment.create({
      orderId: order._id,
      buyerId: order.buyerId,
      sellerId: order.sellerId,
      transactionId,
      receiptNumber,
      amount: order.amount,
      currency: "BDT",
      method: "sslcommerz",
      provider: "sslcommerz",
      status: "pending",
    });

    const categoryName =
      typeof listing.categoryId === "object" &&
      listing.categoryId &&
      "name" in listing.categoryId
        ? String((listing.categoryId as { name: string }).name)
        : "Pre-Owned Goods";

    const serverBase = env.serverUrl.replace(/\/$/, "");

    const session = await initSSLCommerzSession({
      totalAmount: order.amount,
      transactionId,
      productName: listing.title,
      productCategory: categoryName,
      customerName: buyer?.name || req.user!.name,
      customerEmail: buyer?.email || req.user!.email,
      customerAddress: order.shippingAddress,
      customerCity: buyer?.location || "Dhaka",
      customerPhone: order.phone || buyer?.phone || "01700000000",
      successUrl: `${serverBase}/api/payments/success`,
      failUrl: `${serverBase}/api/payments/fail`,
      cancelUrl: `${serverBase}/api/payments/cancel`,
      ipnUrl: `${serverBase}/api/payments/ipn`,
    });

    sendResponse(res, 200, {
      message: "SSLCommerz payment session created",
      data: {
        gatewayUrl: session.gatewayUrl,
        transactionId,
        paymentId: payment._id.toString(),
        receiptNumber,
      },
    });
  }
);

export const handleSSLCommerzSuccess = catchAsync(
  async (req: Request, res: Response) => {
    const tranId = String(req.body?.tran_id || "");
    const valId = String(req.body?.val_id || "");
    const clientBase = env.clientUrl.replace(/\/$/, "");

    if (!tranId || !valId) {
      res.redirect(302, `${clientBase}/payment/fail?reason=missing_params`);
      return;
    }

    try {
      const { payment } = await finalizeVerifiedPayment(tranId, valId);
      res.redirect(
        302,
        `${clientBase}/payment/success?tranId=${encodeURIComponent(
          tranId
        )}&orderId=${encodeURIComponent(payment.orderId.toString())}`
      );
    } catch {
      res.redirect(
        302,
        `${clientBase}/payment/fail?reason=verification_failed`
      );
    }
  }
);

export const handleSSLCommerzFail = catchAsync(
  async (req: Request, res: Response) => {
    const tranId = String(req.body?.tran_id || "");
    const clientBase = env.clientUrl.replace(/\/$/, "");

    if (tranId) {
      const payment = await Payment.findOne({ transactionId: tranId });
      if (
        payment &&
        payment.status !== "succeeded" &&
        payment.status !== "paid"
      ) {
        payment.status = "failed";
        payment.gatewayResponse = (req.body ?? {}) as Record<string, unknown>;
        await payment.save();

        await Order.updateOne(
          { _id: payment.orderId, paymentStatus: { $ne: "paid" } },
          { $set: { paymentStatus: "failed" } }
        );
      }
    }

    res.redirect(
      302,
      `${clientBase}/payment/fail${
        tranId ? `?tranId=${encodeURIComponent(tranId)}` : ""
      }`
    );
  }
);

export const handleSSLCommerzCancel = catchAsync(
  async (req: Request, res: Response) => {
    const tranId = String(req.body?.tran_id || "");
    const clientBase = env.clientUrl.replace(/\/$/, "");

    if (tranId) {
      await Payment.updateOne(
        { transactionId: tranId, status: "pending" },
        { $set: { status: "cancelled" } }
      );
    }

    res.redirect(
      302,
      `${clientBase}/payment/cancel${
        tranId ? `?tranId=${encodeURIComponent(tranId)}` : ""
      }`
    );
  }
);

export const handleSSLCommerzIpn = catchAsync(
  async (req: Request, res: Response) => {
    const tranId = String(req.body?.tran_id || "");
    const valId = String(req.body?.val_id || "");

    if (tranId && valId) {
      await finalizeVerifiedPayment(tranId, valId).catch(() => undefined);
    }

    res.status(200).json({ received: true });
  }
);

export const getPaymentReceipt = catchAsync(
  async (req: Request, res: Response) => {
    const idParam = String(req.params.id);

    const query = Types.ObjectId.isValid(idParam)
      ? { _id: idParam }
      : { transactionId: idParam };

    const payment = await Payment.findOne(query)
      .populate({
        path: "orderId",
        populate: [
          { path: "listingId", select: "title images price condition location" },
          { path: "buyerId", select: "name email phone address location" },
          {
            path: "sellerId",
            select: "name email businessName phone address location",
          },
        ],
      })
      .lean();

    if (!payment) {
      throw new AppError(404, "Payment receipt not found");
    }

    const orderDoc = payment.orderId as unknown as {
      _id: Types.ObjectId;
      buyerId?: { _id: Types.ObjectId; name?: string; email?: string; phone?: string; address?: string; location?: string };
      sellerId?: { _id: Types.ObjectId; name?: string; email?: string; businessName?: string; phone?: string; location?: string };
      listingId?: { _id: Types.ObjectId; title?: string; images?: string[]; price?: number; condition?: string; location?: string };
      amount: number;
      currency?: string;
      status: string;
      paymentStatus: string;
      shippingAddress: string;
      createdAt: Date;
    } | null;

    const buyerIdStr = orderDoc?.buyerId?._id?.toString() || payment.buyerId?.toString();
    const sellerIdStr = orderDoc?.sellerId?._id?.toString() || payment.sellerId?.toString();

    const isAuthorized =
      req.user!.role === "admin" ||
      buyerIdStr === req.user!.id ||
      sellerIdStr === req.user!.id;

    if (!isAuthorized) {
      throw new AppError(403, "You are not authorized to view this receipt");
    }

    sendResponse(res, 200, {
      message: "Payment receipt fetched successfully",
      data: {
        receiptNumber: payment.receiptNumber || payment.transactionId,
        transactionId: payment.transactionId,
        provider: payment.provider || payment.method,
        cardType: payment.cardType || null,
        bankTranId: payment.bankTranId || null,
        amount: payment.amount,
        currency: payment.currency || "BDT",
        status: payment.status,
        paidAt: payment.paidAt || payment.createdAt,
        buyer: orderDoc?.buyerId ?? null,
        seller: orderDoc?.sellerId ?? null,
        listing: orderDoc?.listingId ?? null,
        order: orderDoc
          ? {
              _id: orderDoc._id,
              amount: orderDoc.amount,
              status: orderDoc.status,
              paymentStatus: orderDoc.paymentStatus,
              shippingAddress: orderDoc.shippingAddress,
              createdAt: orderDoc.createdAt,
            }
          : null,
      },
    });
  }
);

export const getAdminPayments = catchAsync(
  async (req: Request, res: Response) => {
    const { status, method, page, limit } = listPaymentsQuerySchema.parse(
      req.query
    );

    const filter: Record<string, unknown> = {};
    if (status) filter.status = status;
    if (method) filter.method = method;

    const skip = (page - 1) * limit;

    const [payments, total] = await Promise.all([
      Payment.find(filter)
        .select("-gatewayResponse")
        .populate({
          path: "orderId",
          populate: [
            { path: "listingId", select: "title price" },
            { path: "buyerId", select: "name email" },
            { path: "sellerId", select: "name email businessName" },
          ],
        })
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Payment.countDocuments(filter),
    ]);

    sendResponse(res, 200, {
      message: "All payment transactions fetched successfully",
      meta: {
        total,
        totalPages: Math.ceil(total / limit),
        currentPage: page,
        limit,
      },
      data: payments,
    });
  }
);
