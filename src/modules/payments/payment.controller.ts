import type { Request, Response } from "express";
import Stripe from "stripe";
import { env } from "../../config/env.js";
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

  const buyerOrders = await Order.find({ buyerId: req.user!.id })
    .select("_id")
    .lean();
  const orderIds = buyerOrders.map((o) => o._id);

  const filter: Record<string, unknown> = { orderId: { $in: orderIds } };
  if (status) filter.status = status;
  if (method) filter.method = method;

  const skip = (page - 1) * limit;

  const [payments, total] = await Promise.all([
    Payment.find(filter)
      .populate({
        path: "orderId",
        populate: [
          { path: "listingId", select: "title images price" },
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
