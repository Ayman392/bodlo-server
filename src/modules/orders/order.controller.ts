import type { Request, Response } from "express";
import { AppError } from "../../utils/AppError.js";
import { catchAsync } from "../../utils/catchAsync.js";
import { sendOrderStatusUpdateEmail } from "../../utils/email.js";
import { createNotification } from "../../utils/notification.js";
import { sendResponse } from "../../utils/sendResponse.js";
import { Listing } from "../listings/listing.model.js";
import { Payment } from "../payments/payment.model.js";
import { User } from "../users/user.model.js";
import { Order } from "./order.model.js";
import { listOrdersQuerySchema } from "./order.validation.js";

export const createOrder = catchAsync(async (req: Request, res: Response) => {
  const buyerId = req.user!.id;
  const { listingId, shippingAddress, deliveryAddress, phone, notes } =
    req.body as {
      listingId: string;
      shippingAddress?: string;
      deliveryAddress?: string;
      phone?: string;
      notes?: string;
    };

  const resolvedAddress = (shippingAddress || deliveryAddress || "").trim();

  // Retrieve listing directly from MongoDB — never trust client-provided price
  const listing = await Listing.findById(listingId);
  if (!listing) {
    throw new AppError(404, "Listing not found");
  }

  if (listing.status === "sold") {
    throw new AppError(400, "This listing has already been sold");
  }

  if (listing.status !== "approved" && listing.status !== "active") {
    throw new AppError(400, "This listing is not available for purchase");
  }

  if (listing.sellerId.toString() === buyerId) {
    throw new AppError(400, "You cannot purchase your own listing");
  }

  const alreadyPaidOrder = await Order.exists({
    listingId: listing._id,
    paymentStatus: "paid",
  });
  if (alreadyPaidOrder) {
    throw new AppError(409, "This listing has already been purchased");
  }

  const order = await Order.create({
    buyerId,
    sellerId: listing.sellerId,
    listingId: listing._id,
    amount: listing.price,
    currency: "BDT",
    status: "pending",
    paymentStatus: "unpaid",
    shippingAddress: resolvedAddress,
    phone,
    notes,
  });

  const buyerName = req.user?.name?.trim() || "A buyer";
  try {
    await createNotification({
      userId: listing.sellerId,
      type: "order_placed",
      title: "New Order Placed",
      href: "/dashboard/seller/sales",
      message: `${buyerName} placed an order for "${listing.title}" (৳${listing.price.toLocaleString("en-BD")}). Awaiting payment.`,
    });
  } catch (error) {
    console.error("[createOrder] Failed to send seller notification:", error);
  }

  sendResponse(res, 201, {
    message: "Order created successfully. Proceed to payment to confirm.",
    data: order,
  });
});

async function queryPaginatedOrders(
  req: Request,
  baseFilter: Record<string, unknown>
) {
  const { status, orderStatus, paymentStatus, from, to, page, limit } =
    listOrdersQuerySchema.parse(req.query);

  const filter: Record<string, unknown> = { ...baseFilter };
  const resolvedStatus = status || orderStatus;
  if (resolvedStatus) filter.status = resolvedStatus;
  if (paymentStatus) filter.paymentStatus = paymentStatus;
  if (from || to) {
    const createdAtFilter: Record<string, Date> = {};
    if (from) {
      createdAtFilter.$gte = /^\d{4}-\d{2}-\d{2}$/.test(from)
        ? new Date(`${from}T00:00:00.000Z`)
        : new Date(from);
    }
    if (to) {
      createdAtFilter.$lte = /^\d{4}-\d{2}-\d{2}$/.test(to)
        ? new Date(`${to}T23:59:59.999Z`)
        : new Date(to);
    }
    filter.createdAt = createdAtFilter;
  }

  const skip = (page - 1) * limit;

  const [orders, total] = await Promise.all([
    Order.find(filter)
      .select(
        "_id buyerId sellerId listingId amount currency status paymentStatus shippingAddress phone notes createdAt updatedAt"
      )
      .populate("listingId", "title images price condition location status")
      .populate("buyerId", "name email profileImage phone address location")
      .populate(
        "sellerId",
        "name email businessName profileImage phone location"
      )
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    Order.countDocuments(filter),
  ]);

  return {
    orders,
    meta: {
      total,
      totalPages: Math.ceil(total / limit),
      currentPage: page,
      limit,
    },
  };
}

export const getBuyerOrders = catchAsync(
  async (req: Request, res: Response) => {
    const { orders, meta } = await queryPaginatedOrders(req, {
      buyerId: req.user!.id,
    });

    sendResponse(res, 200, {
      message: "Buyer orders fetched successfully",
      meta,
      data: orders,
    });
  }
);

export const getSellerSalesOrders = catchAsync(
  async (req: Request, res: Response) => {
    const { orders, meta } = await queryPaginatedOrders(req, {
      sellerId: req.user!.id,
    });

    sendResponse(res, 200, {
      message: "Seller sales orders fetched successfully",
      meta,
      data: orders,
    });
  }
);

export const getSellerPurchaseOrders = catchAsync(
  async (req: Request, res: Response) => {
    const { orders, meta } = await queryPaginatedOrders(req, {
      buyerId: req.user!.id,
    });

    sendResponse(res, 200, {
      message: "Seller purchase orders fetched successfully",
      meta,
      data: orders,
    });
  }
);

export const getAdminOrders = catchAsync(
  async (req: Request, res: Response) => {
    const { orders, meta } = await queryPaginatedOrders(req, {});

    sendResponse(res, 200, {
      message: "All orders fetched successfully",
      meta,
      data: orders,
    });
  }
);

export const getOrderById = catchAsync(async (req: Request, res: Response) => {
  const id = String(req.params.id);

  const [order, payments] = await Promise.all([
    Order.findById(id)
      .populate("listingId", "title images price condition location status")
      .populate("buyerId", "name email profileImage phone address")
      .populate("sellerId", "name email businessName profileImage phone")
      .lean(),
    Payment.find({ orderId: id })
      .select("-gatewayResponse")
      .sort({ createdAt: -1 })
      .lean(),
  ]);

  const payment =
    payments.find((p) => p.status === "paid" || p.status === "succeeded") ??
    payments[0] ??
    null;

  if (!order) {
    throw new AppError(404, "Order not found");
  }

  const buyerId =
    typeof order.buyerId === "object" &&
    order.buyerId !== null &&
    "_id" in order.buyerId
      ? String(order.buyerId._id)
      : String(order.buyerId);
  const sellerId =
    typeof order.sellerId === "object" &&
    order.sellerId !== null &&
    "_id" in order.sellerId
      ? String(order.sellerId._id)
      : String(order.sellerId);

  const isAuthorized =
    req.user!.role === "admin" ||
    buyerId === req.user!.id ||
    sellerId === req.user!.id;

  if (!isAuthorized) {
    throw new AppError(403, "You are not authorized to view this order");
  }

  sendResponse(res, 200, {
    message: "Order fetched successfully",
    data: {
      ...order,
      payment: payment ?? null,
    },
  });
});

async function markOrderShippedInternal(orderId: string, sellerUserId: string) {
  const order = await Order.findById(orderId);
  if (!order) {
    throw new AppError(404, "Order not found");
  }

  if (order.sellerId.toString() !== sellerUserId) {
    throw new AppError(403, "Only the seller of this order can mark it shipped");
  }

  if (order.paymentStatus !== "paid") {
    throw new AppError(400, "Cannot ship an unpaid order");
  }

  if (order.status !== "confirmed") {
    throw new AppError(
      400,
      `Order cannot be marked shipped from status "${order.status}"`
    );
  }

  order.status = "shipped";
  await order.save();

  const [buyer, listing] = await Promise.all([
    User.findById(order.buyerId).select("name email").lean(),
    Listing.findById(order.listingId).select("title").lean(),
  ]);

  const listingTitle = listing?.title ?? "your Bodlo item";

  await createNotification({
    userId: order.buyerId,
    type: "order_shipped",
    title: "Order Shipped",
    href: "/dashboard/user/orders",
    message: `Your order for "${listingTitle}" has been shipped by the seller.`,
  });

  if (buyer) {
    await sendOrderStatusUpdateEmail({
      to: buyer.email,
      recipientName: buyer.name,
      orderId: order._id.toString(),
      listingTitle,
      status: "shipped",
    });
  }

  return order;
}

async function markOrderDeliveredInternal(orderId: string, buyerUserId: string) {
  const order = await Order.findById(orderId);
  if (!order) {
    throw new AppError(404, "Order not found");
  }

  if (order.buyerId.toString() !== buyerUserId) {
    throw new AppError(
      403,
      "Only the buyer of this order can confirm delivery"
    );
  }

  if (order.status !== "shipped") {
    throw new AppError(
      400,
      `Order must be shipped before marking delivered (current status: "${order.status}")`
    );
  }

  order.status = "delivered";
  await order.save();

  const [seller, listing] = await Promise.all([
    User.findById(order.sellerId).select("name email").lean(),
    Listing.findById(order.listingId).select("title").lean(),
  ]);

  const listingTitle = listing?.title ?? "your Bodlo item";

  await createNotification({
    userId: order.sellerId,
    type: "order_delivered",
    message: `The buyer confirmed delivery for "${listingTitle}".`,
  });

  if (seller) {
    await sendOrderStatusUpdateEmail({
      to: seller.email,
      recipientName: seller.name,
      orderId: order._id.toString(),
      listingTitle,
      status: "delivered",
    });
  }

  return order;
}

async function adminUpdateOrderStatusInternal(
  orderId: string,
  status: "cancelled" | "refunded",
  reason?: string
) {
  const order = await Order.findById(orderId);
  if (!order) {
    throw new AppError(404, "Order not found");
  }

  if (order.status === status) {
    throw new AppError(400, `Order is already marked as "${status}"`);
  }

  if (status === "refunded") {
    const hasRefundablePayment = await Payment.exists({
      orderId: order._id,
      status: { $in: ["paid", "succeeded", "refund_required"] },
    });

    if (order.paymentStatus !== "paid" && !hasRefundablePayment) {
      throw new AppError(400, "Only paid orders can be marked refunded");
    }
  }

  const wasWinningPaidOrder = order.paymentStatus === "paid";

  order.status = status;
  if (status === "refunded") {
    order.paymentStatus = "refunded";
  }
  await order.save();

  if (status === "refunded") {
    await Payment.updateMany(
      {
        orderId: order._id,
        status: { $in: ["paid", "succeeded", "refund_required"] },
      },
      { $set: { status: "refunded" } }
    );
  }

  // Only reopen the listing if this was a paid order and no other paid/active order owns it
  if (wasWinningPaidOrder) {
    const otherActiveOrder = await Order.exists({
      _id: { $ne: order._id },
      listingId: order.listingId,
      $or: [
        { paymentStatus: "paid" },
        { status: { $in: ["confirmed", "shipped", "delivered"] } },
      ],
    });

    if (!otherActiveOrder) {
      await Listing.updateOne(
        { _id: order.listingId, status: "sold" },
        { $set: { status: "approved" } }
      );
    }
  }

  const [buyer, seller, listing] = await Promise.all([
    User.findById(order.buyerId).select("name email").lean(),
    User.findById(order.sellerId).select("name email").lean(),
    Listing.findById(order.listingId).select("title").lean(),
  ]);

  const listingTitle = listing?.title ?? "Bodlo item";
  const noteText = reason ? ` Note: ${reason}` : "";

  await Promise.all([
    createNotification({
      userId: order.buyerId,
      type: `order_${status}`,
      message: `Your order for "${listingTitle}" has been ${status} by an administrator.${noteText}`,
    }),
    createNotification({
      userId: order.sellerId,
      type: `order_${status}`,
      message: `Order for "${listingTitle}" has been ${status} by an administrator.${noteText}`,
    }),
  ]);

  await Promise.allSettled([
    buyer
      ? sendOrderStatusUpdateEmail({
          to: buyer.email,
          recipientName: buyer.name,
          orderId: order._id.toString(),
          listingTitle,
          status,
          reason,
        })
      : Promise.resolve(),
    seller
      ? sendOrderStatusUpdateEmail({
          to: seller.email,
          recipientName: seller.name,
          orderId: order._id.toString(),
          listingTitle,
          status,
          reason,
        })
      : Promise.resolve(),
  ]);

  return order;
}

export const shipOrderSeller = catchAsync(
  async (req: Request, res: Response) => {
    const order = await markOrderShippedInternal(
      String(req.params.id),
      req.user!.id
    );

    sendResponse(res, 200, {
      message: "Order marked as shipped",
      data: order,
    });
  }
);

export const deliverOrderBuyer = catchAsync(
  async (req: Request, res: Response) => {
    const order = await markOrderDeliveredInternal(
      String(req.params.id),
      req.user!.id
    );

    sendResponse(res, 200, {
      message: "Order marked as delivered",
      data: order,
    });
  }
);

export const updateOrderStatusAdmin = catchAsync(
  async (req: Request, res: Response) => {
    const { status, reason } = req.body as {
      status: "cancelled" | "refunded";
      reason?: string;
    };

    const order = await adminUpdateOrderStatusInternal(
      String(req.params.id),
      status,
      reason
    );

    sendResponse(res, 200, {
      message: `Order marked as ${status}`,
      data: order,
    });
  }
);

export const updateOrderStatusByRole = catchAsync(
  async (req: Request, res: Response) => {
    const orderId = String(req.params.id);
    const body = req.body as {
      status?: "confirmed" | "shipped" | "delivered" | "cancelled" | "refunded";
      orderStatus?:
        | "confirmed"
        | "shipped"
        | "delivered"
        | "cancelled"
        | "refunded";
      reason?: string;
    };

    const targetStatus = body.orderStatus || body.status;
    if (!targetStatus) {
      throw new AppError(400, "Target order status is required");
    }

    const order = await Order.findById(orderId);
    if (!order) {
      throw new AppError(404, "Order not found");
    }

    const isAdmin = req.user!.role === "admin";
    const isBuyer = order.buyerId.toString() === req.user!.id;
    const isSeller = order.sellerId.toString() === req.user!.id;
    const isApprovedSeller =
      isSeller &&
      req.user!.role === "seller" &&
      req.user!.sellerStatus === "approved";

    // Refund is admin-only
    if (targetStatus === "refunded") {
      if (!isAdmin) {
        throw new AppError(403, "Only administrators can refund orders");
      }
      const updated = await adminUpdateOrderStatusInternal(
        orderId,
        "refunded",
        body.reason
      );
      sendResponse(res, 200, {
        message: "Order marked as refunded",
        data: updated,
      });
      return;
    }

    // Buyer permissions: cancel unpaid/failed pending orders, or confirm delivery of shipped orders
    if (isBuyer && !isAdmin && !isSeller) {
      if (targetStatus === "cancelled") {
        if (
          order.status !== "pending" ||
          !["unpaid", "failed"].includes(order.paymentStatus)
        ) {
          throw new AppError(
            400,
            "Buyers can only cancel pending orders with unpaid or failed payment"
          );
        }
        order.status = "cancelled";
        await order.save();
        sendResponse(res, 200, {
          message: "Order cancelled successfully",
          data: order,
        });
        return;
      }

      if (targetStatus === "delivered") {
        const updated = await markOrderDeliveredInternal(orderId, req.user!.id);
        sendResponse(res, 200, {
          message: "Order marked as delivered",
          data: updated,
        });
        return;
      }

      throw new AppError(
        403,
        "Buyers can only cancel pending orders with unpaid or failed payment or confirm delivery"
      );
    }

    // Seller or Admin authorization checks
    if (!isAdmin && !isSeller) {
      throw new AppError(403, "You are not authorized to update this order");
    }

    if (!isAdmin && !isApprovedSeller) {
      throw new AppError(
        403,
        "Your seller account must be approved to manage sales orders"
      );
    }

    if (
      (targetStatus === "confirmed" ||
        targetStatus === "shipped" ||
        targetStatus === "delivered") &&
      order.paymentStatus !== "paid"
    ) {
      throw new AppError(
        400,
        `Cannot mark order as "${targetStatus}" before payment is completed`
      );
    }

    if (targetStatus === "shipped") {
      const updated = isAdmin
        ? await (async () => {
            if (order.status !== "confirmed") {
              throw new AppError(
                400,
                `Order cannot be marked shipped from status "${order.status}"`
              );
            }
            order.status = "shipped";
            await order.save();
            await createNotification({
              userId: order.buyerId,
              type: "order_shipped",
              title: "Order Shipped",
              href: "/dashboard/user/orders",
              message: "Your Bodlo order has been shipped.",
            });
            return order;
          })()
        : await markOrderShippedInternal(orderId, req.user!.id);

      sendResponse(res, 200, {
        message: "Order marked as shipped",
        data: updated,
      });
      return;
    }

    if (targetStatus === "cancelled") {
      if (isAdmin) {
        const updated = await adminUpdateOrderStatusInternal(
          orderId,
          "cancelled",
          body.reason
        );
        sendResponse(res, 200, {
          message: "Order marked as cancelled",
          data: updated,
        });
        return;
      }

      if (order.paymentStatus === "paid") {
        throw new AppError(
          400,
          "Paid orders cannot be cancelled by the seller. Please ask an administrator to process a refund."
        );
      }

      if (order.status !== "pending") {
        throw new AppError(
          400,
          `Order cannot be cancelled from status "${order.status}"`
        );
      }

      order.status = "cancelled";
      await order.save();
      await createNotification({
        userId: order.buyerId,
        type: "order_cancelled",
        title: "Order Cancelled",
        href: "/dashboard/user/orders",
        message: `Your order has been cancelled by the seller.${body.reason ? ` Reason: ${body.reason}` : ""}`,
      });
      sendResponse(res, 200, {
        message: "Order cancelled successfully",
        data: order,
      });
      return;
    }

    // confirmed or delivered by approved seller/admin (buyer confirmation handled above)
    if (targetStatus === "confirmed" && order.status !== "pending") {
      throw new AppError(
        400,
        `Order cannot be marked confirmed from status "${order.status}"`
      );
    }

    if (
      targetStatus === "delivered" &&
      order.status !== "shipped" &&
      order.status !== "confirmed"
    ) {
      throw new AppError(
        400,
        `Order cannot be marked delivered from status "${order.status}"`
      );
    }

    order.status = targetStatus;
    await order.save();

    const titleMap: Record<string, string> = {
      confirmed: "Order Confirmed",
      delivered: "Order Delivered",
    };

    if (targetStatus === "delivered") {
      const [buyer, listing] = await Promise.all([
        User.findById(order.buyerId).select("name email").lean(),
        Listing.findById(order.listingId).select("title").lean(),
      ]);
      const listingTitle = listing?.title ?? "your Bodlo item";

      await Promise.allSettled([
        createNotification({
          userId: order.buyerId,
          type: "order_delivered",
          title: "Order Delivered",
          href: `/dashboard/user/orders/${order._id.toString()}`,
          message: `Your order for "${listingTitle}" has been marked as delivered.`,
        }),
        buyer
          ? sendOrderStatusUpdateEmail({
              to: buyer.email,
              recipientName: buyer.name,
              orderId: order._id.toString(),
              listingTitle,
              status: "delivered",
              dashboardPath: `/dashboard/user/orders/${order._id.toString()}`,
            })
          : Promise.resolve(),
      ]);
    } else {
      await createNotification({
        userId: order.buyerId,
        type: `order_${targetStatus}`,
        title: titleMap[targetStatus] || "Order Updated",
        href: "/dashboard/user/orders",
        message: `Your order status has been updated to "${targetStatus}".`,
      });
    }

    sendResponse(res, 200, {
      message: `Order marked as ${targetStatus}`,
      data: order,
    });
  }
);
