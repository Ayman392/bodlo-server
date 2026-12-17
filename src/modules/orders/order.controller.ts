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
  const { listingId, shippingAddress } = req.body as {
    listingId: string;
    shippingAddress: string;
  };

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
    status: "pending",
    paymentStatus: "unpaid",
    shippingAddress,
  });

  sendResponse(res, 201, {
    message: "Order created successfully. Proceed to payment to confirm.",
    data: order,
  });
});

async function queryPaginatedOrders(
  req: Request,
  baseFilter: Record<string, unknown>
) {
  const { status, paymentStatus, page, limit } = listOrdersQuerySchema.parse(
    req.query
  );

  const filter: Record<string, unknown> = { ...baseFilter };
  if (status) filter.status = status;
  if (paymentStatus) filter.paymentStatus = paymentStatus;

  const skip = (page - 1) * limit;

  const [orders, total] = await Promise.all([
    Order.find(filter)
      .populate("listingId", "title images price condition location status")
      .populate("buyerId", "name email profileImage phone address")
      .populate("sellerId", "name email businessName profileImage phone")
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

  const order = await Order.findById(id)
    .populate("listingId", "title images price condition location status")
    .populate("buyerId", "name email profileImage phone address")
    .populate("sellerId", "name email businessName profileImage phone")
    .lean();

  if (!order) {
    throw new AppError(404, "Order not found");
  }

  const buyerId =
    typeof order.buyerId === "object" && order.buyerId !== null && "_id" in order.buyerId
      ? String(order.buyerId._id)
      : String(order.buyerId);
  const sellerId =
    typeof order.sellerId === "object" && order.sellerId !== null && "_id" in order.sellerId
      ? String(order.sellerId._id)
      : String(order.sellerId);

  const isAuthorized =
    req.user!.role === "admin" ||
    buyerId === req.user!.id ||
    sellerId === req.user!.id;

  if (!isAuthorized) {
    throw new AppError(403, "You are not authorized to view this order");
  }

  const payment = await Payment.findOne({ orderId: order._id }).lean();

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

  if (status === "refunded" && order.paymentStatus !== "paid") {
    throw new AppError(400, "Only paid orders can be marked refunded");
  }

  if (order.status === status) {
    throw new AppError(400, `Order is already marked as "${status}"`);
  }

  order.status = status;
  if (status === "refunded") {
    order.paymentStatus = "refunded";
    await Payment.updateMany(
      { orderId: order._id, status: "paid" },
      { $set: { status: "refunded" } }
    );
  }
  await order.save();

  // Reopen listing if it was sold via this cancelled/refunded order
  await Listing.updateOne(
    { _id: order.listingId, status: "sold" },
    { $set: { status: "approved" } }
  );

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
    const { status, reason } = req.body as {
      status: "shipped" | "delivered" | "cancelled" | "refunded";
      reason?: string;
    };

    if (status === "shipped") {
      if (
        req.user!.role !== "seller" ||
        req.user!.sellerStatus !== "approved"
      ) {
        throw new AppError(
          403,
          "Only an approved seller can mark an order as shipped"
        );
      }
      const order = await markOrderShippedInternal(orderId, req.user!.id);
      sendResponse(res, 200, {
        message: "Order marked as shipped",
        data: order,
      });
      return;
    }

    if (status === "delivered") {
      const order = await markOrderDeliveredInternal(orderId, req.user!.id);
      sendResponse(res, 200, {
        message: "Order marked as delivered",
        data: order,
      });
      return;
    }

    if (req.user!.role !== "admin") {
      throw new AppError(
        403,
        "Only administrators can cancel or refund orders"
      );
    }

    const order = await adminUpdateOrderStatusInternal(orderId, status, reason);
    sendResponse(res, 200, {
      message: `Order marked as ${status}`,
      data: order,
    });
  }
);
