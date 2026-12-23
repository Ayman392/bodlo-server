import type { Request, Response } from "express";
import type { Types } from "mongoose";
import { AppError } from "../../utils/AppError.js";
import { catchAsync } from "../../utils/catchAsync.js";
import { sendBodloEmail } from "../../utils/email.js";
import { createNotification } from "../../utils/notification.js";
import { escapeRegex } from "../../utils/regex.js";
import { sendResponse } from "../../utils/sendResponse.js";
import { Order } from "../orders/order.model.js";
import { Payment } from "../payments/payment.model.js";
import { Review } from "../reviews/review.model.js";
import { User } from "../users/user.model.js";
import {
  adminListReviewsQuerySchema,
  adminListTransactionsQuerySchema,
  adminListUsersQuerySchema,
} from "./admin.validation.js";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export const getAdminUsers = catchAsync(
  async (req: Request, res: Response) => {
    const { search, status, role, page, limit } =
      adminListUsersQuerySchema.parse(req.query);

    const filter: Record<string, unknown> = {};

    if (search) {
      const regex = new RegExp(escapeRegex(search), "i");
      filter.$or = [
        { name: regex },
        { email: regex },
        { businessName: regex },
        { phone: regex },
      ];
    }

    if (status === "active") {
      filter.isBanned = { $ne: true };
    } else if (status === "banned") {
      filter.isBanned = true;
    }

    if (role) {
      filter.role = role;
    }

    const skip = (page - 1) * limit;

    const [users, total] = await Promise.all([
      User.find(filter)
        .select(
          "name email profileImage phone address location role sellerStatus businessName isVerified isBanned createdAt"
        )
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      User.countDocuments(filter),
    ]);

    const userIds = users.map((u) => u._id);
    const orderCountAgg = userIds.length
      ? await Order.aggregate<{ _id: Types.ObjectId; count: number }>([
          {
            $match: {
              $or: [
                { buyerId: { $in: userIds } },
                { sellerId: { $in: userIds } },
              ],
            },
          },
          { $project: { participants: ["$buyerId", "$sellerId"] } },
          { $unwind: "$participants" },
          { $match: { participants: { $in: userIds } } },
          { $group: { _id: "$participants", count: { $sum: 1 } } },
        ])
      : [];

    const countMap = new Map<string, number>();
    for (const entry of orderCountAgg) {
      countMap.set(entry._id.toString(), entry.count);
    }

    const enrichedUsers = users.map((user) => ({
      ...user,
      orderCount: countMap.get(user._id.toString()) ?? 0,
    }));

    sendResponse(res, 200, {
      message: "Users fetched successfully",
      meta: {
        total,
        totalPages: Math.ceil(total / limit),
        currentPage: page,
        limit,
      },
      data: enrichedUsers,
    });
  }
);

export const getAdminUserOrders = catchAsync(
  async (req: Request, res: Response) => {
    const userId = String(req.params.id);

    const [exists, orders] = await Promise.all([
      User.exists({ _id: userId }),
      Order.find({
        $or: [{ buyerId: userId }, { sellerId: userId }],
      })
        .select(
          "_id buyerId sellerId listingId amount currency status paymentStatus createdAt"
        )
        .populate("listingId", "title images price")
        .populate("buyerId", "name email")
        .populate("sellerId", "name email businessName")
        .sort({ createdAt: -1 })
        .lean(),
    ]);

    if (!exists) {
      throw new AppError(404, "User not found");
    }

    sendResponse(res, 200, {
      message: "User orders fetched successfully",
      data: orders,
    });
  }
);

export const toggleAdminBanUser = catchAsync(
  async (req: Request, res: Response) => {
    const targetUserId = String(req.params.id);

    if (targetUserId === req.user!.id) {
      throw new AppError(400, "Administrators cannot ban themselves");
    }

    const user = await User.findById(targetUserId).select("-password");
    if (!user) {
      throw new AppError(404, "User not found");
    }

    const body = (req.body ?? {}) as { isBanned?: boolean };
    const nextBanState =
      typeof body.isBanned === "boolean" ? body.isBanned : !user.isBanned;

    user.isBanned = nextBanState;
    await user.save();

    try {
      await createNotification({
        userId: user._id,
        type: nextBanState ? "account_banned" : "account_unbanned",
        title: nextBanState ? "Account Suspended" : "Account Restored",
        message: nextBanState
          ? "Your Bodlo account has been suspended by an administrator."
          : "Your Bodlo account suspension has been lifted.",
      });
    } catch (err) {
      console.error("[Admin ban notification]", err);
    }

    sendResponse(res, 200, {
      message: nextBanState
        ? "User banned successfully"
        : "User unbanned successfully",
      data: user,
    });
  }
);

export const promoteAdminUserToSeller = catchAsync(
  async (req: Request, res: Response) => {
    const targetUserId = String(req.params.id);
    const body = (req.body ?? {}) as {
      businessName?: string;
      businessDescription?: string;
    };

    const user = await User.findById(targetUserId).select("-password");
    if (!user) {
      throw new AppError(404, "User not found");
    }

    if (user.role === "admin") {
      throw new AppError(
        400,
        "Cannot change an administrator account via seller promotion"
      );
    }

    user.role = "seller";
    user.sellerStatus = "approved";
    user.isVerified = true;
    if (body.businessName) user.businessName = body.businessName;
    if (body.businessDescription) {
      user.businessDescription = body.businessDescription;
    }

    await user.save();

    const safeName = escapeHtml(user.name);

    const results = await Promise.allSettled([
      createNotification({
        userId: user._id,
        type: "seller_promoted",
        title: "Seller Account Activated",
        message:
          "You have been promoted to an approved seller on Bodlo! You can now publish listings.",
      }),
      sendBodloEmail({
        to: user.email,
        subject: "You are now an Approved Seller on Bodlo!",
        title: "Seller Account Activated",
        bodyHtml: `
          <p>Hi ${safeName},</p>
          <p>An administrator has promoted your account to an <strong>Approved Seller</strong> on Bodlo.</p>
          <p>You can now create listings and start selling pre-owned goods to the community.</p>
        `,
      }),
    ]);

    for (const result of results) {
      if (result.status === "rejected") {
        console.error("[Admin promote side-effect]", result.reason);
      }
    }

    sendResponse(res, 200, {
      message: "User promoted to approved seller successfully",
      data: user,
    });
  }
);

export const getAdminTransactions = catchAsync(
  async (req: Request, res: Response) => {
    const { status, page, limit } = adminListTransactionsQuerySchema.parse(
      req.query
    );

    const filter: Record<string, unknown> = {};
    if (status && status !== "all") {
      if (status === "paid") {
        filter.status = { $in: ["paid", "succeeded"] };
      } else if (status === "failed") {
        filter.status = { $in: ["failed", "cancelled"] };
      } else {
        filter.status = status;
      }
    }

    const skip = (page - 1) * limit;

    const [payments, total, summaryAgg] = await Promise.all([
      Payment.find(filter)
        .select(
          "_id orderId buyerId sellerId transactionId receiptNumber amount currency method provider status refundReason cardType paidAt createdAt"
        )
        .populate("buyerId", "name email")
        .populate("sellerId", "name email businessName")
        .populate({
          path: "orderId",
          select: "_id amount status paymentStatus createdAt buyerId sellerId listingId",
          populate: [
            { path: "buyerId", select: "name email" },
            { path: "sellerId", select: "name email businessName" },
            { path: "listingId", select: "title price" },
          ],
        })
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Payment.countDocuments(filter),
      Payment.aggregate<{
        totalTransactions: number;
        totalPaidRevenue: number;
        paidCount: number;
        pendingCount: number;
        failedCount: number;
        refundRequiredAmount: number;
        refundRequiredCount: number;
        refundedAmount: number;
        refundedCount: number;
      }>([
        {
          $group: {
            _id: null,
            totalTransactions: { $sum: 1 },
            totalPaidRevenue: {
              $sum: {
                $cond: [
                  { $in: ["$status", ["paid", "succeeded"]] },
                  "$amount",
                  0,
                ],
              },
            },
            paidCount: {
              $sum: {
                $cond: [{ $in: ["$status", ["paid", "succeeded"]] }, 1, 0],
              },
            },
            pendingCount: {
              $sum: { $cond: [{ $eq: ["$status", "pending"] }, 1, 0] },
            },
            failedCount: {
              $sum: {
                $cond: [{ $in: ["$status", ["failed", "cancelled"]] }, 1, 0],
              },
            },
            refundRequiredAmount: {
              $sum: {
                $cond: [{ $eq: ["$status", "refund_required"] }, "$amount", 0],
              },
            },
            refundRequiredCount: {
              $sum: {
                $cond: [{ $eq: ["$status", "refund_required"] }, 1, 0],
              },
            },
            refundedAmount: {
              $sum: {
                $cond: [{ $eq: ["$status", "refunded"] }, "$amount", 0],
              },
            },
            refundedCount: {
              $sum: { $cond: [{ $eq: ["$status", "refunded"] }, 1, 0] },
            },
          },
        },
        { $project: { _id: 0 } },
      ]),
    ]);

    const summary = summaryAgg[0] ?? {
      totalTransactions: 0,
      totalPaidRevenue: 0,
      paidCount: 0,
      pendingCount: 0,
      failedCount: 0,
      refundRequiredAmount: 0,
      refundRequiredCount: 0,
      refundedAmount: 0,
      refundedCount: 0,
    };

    sendResponse(res, 200, {
      message: "Transactions fetched successfully",
      meta: {
        total,
        totalPages: Math.ceil(total / limit),
        currentPage: page,
        limit,
      },
      data: {
        transactions: payments,
        summary,
      },
    });
  }
);

export const getAdminReviews = catchAsync(
  async (req: Request, res: Response) => {
    const { rating, page, limit } = adminListReviewsQuerySchema.parse(
      req.query
    );

    const filter: Record<string, unknown> = {};
    if (rating !== undefined) {
      filter.rating = rating;
    }

    const skip = (page - 1) * limit;

    const [reviews, total] = await Promise.all([
      Review.find(filter)
        .select("_id orderId reviewerId sellerId listingId rating comment createdAt")
        .populate("reviewerId", "name email profileImage")
        .populate("sellerId", "name email businessName")
        .populate("listingId", "title price")
        .populate("orderId", "amount status")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Review.countDocuments(filter),
    ]);

    sendResponse(res, 200, {
      message: "Reviews fetched successfully",
      meta: {
        total,
        totalPages: Math.ceil(total / limit),
        currentPage: page,
        limit,
      },
      data: reviews,
    });
  }
);

export const deleteAdminReview = catchAsync(
  async (req: Request, res: Response) => {
    const id = String(req.params.id);
    const deleted = await Review.findByIdAndDelete(id).lean();

    if (!deleted) {
      throw new AppError(404, "Review not found");
    }

    sendResponse(res, 200, {
      message: "Review deleted successfully",
      data: { id },
    });
  }
);
