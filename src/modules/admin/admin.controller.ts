import type { Request, Response } from "express";
import { Types } from "mongoose";
import { AppError } from "../../utils/AppError.js";
import { catchAsync } from "../../utils/catchAsync.js";
import { sendBodloEmail } from "../../utils/email.js";
import { createNotification } from "../../utils/notification.js";
import { escapeRegex } from "../../utils/regex.js";
import { sendResponse } from "../../utils/sendResponse.js";
import { Listing } from "../listings/listing.model.js";
import { Order } from "../orders/order.model.js";
import { Payment } from "../payments/payment.model.js";
import { Review } from "../reviews/review.model.js";
import { SellerApplication } from "../sellerApplications/sellerApplication.model.js";
import { User } from "../users/user.model.js";
import {
  adminListReviewsQuerySchema,
  adminListSellersQuerySchema,
  adminListTransactionsQuerySchema,
  adminListUsersQuerySchema,
  adminSellerDetailsQuerySchema,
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

export const getAdminSellers = catchAsync(
  async (req: Request, res: Response) => {
    const { search, sellerStatus, status, page, limit } =
      adminListSellersQuerySchema.parse(req.query);

    const baseSellerMatch: Record<string, unknown> = {
      $or: [
        { role: "seller" },
        { sellerStatus: { $in: ["pending", "approved", "rejected"] } },
      ],
    };

    const conditions: Record<string, unknown>[] = [baseSellerMatch];

    if (search) {
      const regex = new RegExp(escapeRegex(search), "i");
      conditions.push({
        $or: [
          { name: regex },
          { email: regex },
          { businessName: regex },
          { phone: regex },
          { location: regex },
        ],
      });
    }

    if (sellerStatus && sellerStatus !== "all") {
      conditions.push({ sellerStatus });
    }

    if (status === "active") {
      conditions.push({ isBanned: { $ne: true } });
    } else if (status === "banned") {
      conditions.push({ isBanned: true });
    }

    const filter =
      conditions.length === 1 ? baseSellerMatch : { $and: conditions };

    const skip = (page - 1) * limit;

    const [sellers, total, summaryAgg] = await Promise.all([
      User.find(filter)
        .select(
          "name email profileImage phone address location role sellerStatus businessName businessDescription isVerified isBanned createdAt"
        )
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      User.countDocuments(filter),
      User.aggregate<{
        totalSellers: number;
        pendingCount: number;
        approvedCount: number;
        rejectedCount: number;
        bannedCount: number;
      }>([
        { $match: baseSellerMatch },
        {
          $group: {
            _id: null,
            totalSellers: { $sum: 1 },
            pendingCount: {
              $sum: { $cond: [{ $eq: ["$sellerStatus", "pending"] }, 1, 0] },
            },
            approvedCount: {
              $sum: { $cond: [{ $eq: ["$sellerStatus", "approved"] }, 1, 0] },
            },
            rejectedCount: {
              $sum: { $cond: [{ $eq: ["$sellerStatus", "rejected"] }, 1, 0] },
            },
            bannedCount: {
              $sum: { $cond: [{ $eq: ["$isBanned", true] }, 1, 0] },
            },
          },
        },
        { $project: { _id: 0 } },
      ]),
    ]);

    const sellerIds = sellers.map((s) => s._id);

    const [listingStatsAgg, salesStatsAgg, reviewStatsAgg, latestAppsAgg] =
      sellerIds.length
        ? await Promise.all([
            Listing.aggregate<{
              _id: Types.ObjectId;
              totalListings: number;
              activeListings: number;
              pendingListings: number;
              soldListings: number;
              totalViews: number;
            }>([
              { $match: { sellerId: { $in: sellerIds } } },
              {
                $group: {
                  _id: "$sellerId",
                  totalListings: { $sum: 1 },
                  activeListings: {
                    $sum: {
                      $cond: [
                        { $in: ["$status", ["approved", "active"]] },
                        1,
                        0,
                      ],
                    },
                  },
                  pendingListings: {
                    $sum: { $cond: [{ $eq: ["$status", "pending"] }, 1, 0] },
                  },
                  soldListings: {
                    $sum: { $cond: [{ $eq: ["$status", "sold"] }, 1, 0] },
                  },
                  totalViews: { $sum: { $ifNull: ["$views", 0] } },
                },
              },
            ]),
            Order.aggregate<{
              _id: Types.ObjectId;
              totalSalesOrders: number;
              paidOrders: number;
              deliveredOrders: number;
              totalSalesAmount: number;
            }>([
              { $match: { sellerId: { $in: sellerIds } } },
              {
                $group: {
                  _id: "$sellerId",
                  totalSalesOrders: { $sum: 1 },
                  paidOrders: {
                    $sum: {
                      $cond: [{ $eq: ["$paymentStatus", "paid"] }, 1, 0],
                    },
                  },
                  deliveredOrders: {
                    $sum: {
                      $cond: [{ $eq: ["$status", "delivered"] }, 1, 0],
                    },
                  },
                  totalSalesAmount: {
                    $sum: {
                      $cond: [{ $eq: ["$paymentStatus", "paid"] }, "$amount", 0],
                    },
                  },
                },
              },
              {
                $project: {
                  totalSalesOrders: 1,
                  paidOrders: 1,
                  deliveredOrders: 1,
                  totalSalesAmount: { $round: ["$totalSalesAmount", 2] },
                },
              },
            ]),
            Review.aggregate<{
              _id: Types.ObjectId;
              averageRating: number;
              totalReviews: number;
            }>([
              { $match: { sellerId: { $in: sellerIds } } },
              {
                $group: {
                  _id: "$sellerId",
                  averageRating: { $avg: "$rating" },
                  totalReviews: { $sum: 1 },
                },
              },
              {
                $project: {
                  averageRating: { $round: ["$averageRating", 2] },
                  totalReviews: 1,
                },
              },
            ]),
            SellerApplication.aggregate<{
              _id: Types.ObjectId;
              latestApplication: {
                _id: Types.ObjectId;
                businessName: string;
                businessDescription: string;
                nidOrDocument: string;
                phone?: string;
                address?: string;
                reason?: string;
                adminNote?: string;
                status: "pending" | "approved" | "rejected";
                reviewedAt?: Date;
                createdAt: Date;
              };
            }>([
              { $match: { userId: { $in: sellerIds } } },
              { $sort: { createdAt: -1 } },
              {
                $group: {
                  _id: "$userId",
                  latestApplication: {
                    $first: {
                      _id: "$_id",
                      businessName: "$businessName",
                      businessDescription: "$businessDescription",
                      nidOrDocument: "$nidOrDocument",
                      phone: "$phone",
                      address: "$address",
                      reason: "$reason",
                      adminNote: "$adminNote",
                      status: "$status",
                      reviewedAt: "$reviewedAt",
                      createdAt: "$createdAt",
                    },
                  },
                },
              },
            ]),
          ])
        : [[], [], [], []];

    const listingStatsMap = new Map(
      listingStatsAgg.map((entry) => [entry._id.toString(), entry])
    );
    const salesStatsMap = new Map(
      salesStatsAgg.map((entry) => [entry._id.toString(), entry])
    );
    const reviewStatsMap = new Map(
      reviewStatsAgg.map((entry) => [entry._id.toString(), entry])
    );
    const latestAppMap = new Map(
      latestAppsAgg.map((entry) => [
        entry._id.toString(),
        entry.latestApplication,
      ])
    );

    const enrichedSellers = sellers.map((seller) => {
      const id = seller._id.toString();
      const lStats = listingStatsMap.get(id);
      const sStats = salesStatsMap.get(id);
      const rStats = reviewStatsMap.get(id);

      return {
        ...seller,
        totalListings: lStats?.totalListings ?? 0,
        activeListings: lStats?.activeListings ?? 0,
        pendingListings: lStats?.pendingListings ?? 0,
        soldListings: lStats?.soldListings ?? 0,
        totalViews: lStats?.totalViews ?? 0,
        totalSalesOrders: sStats?.totalSalesOrders ?? 0,
        paidOrders: sStats?.paidOrders ?? 0,
        deliveredOrders: sStats?.deliveredOrders ?? 0,
        totalSalesAmount: sStats?.totalSalesAmount ?? 0,
        averageRating: rStats?.averageRating ?? 0,
        totalReviews: rStats?.totalReviews ?? 0,
        latestApplication: latestAppMap.get(id) ?? null,
      };
    });

    const summary = summaryAgg[0] ?? {
      totalSellers: 0,
      pendingCount: 0,
      approvedCount: 0,
      rejectedCount: 0,
      bannedCount: 0,
    };

    sendResponse(res, 200, {
      message: "Sellers fetched successfully",
      meta: {
        total,
        totalPages: Math.ceil(total / limit),
        currentPage: page,
        limit,
      },
      data: {
        sellers: enrichedSellers,
        summary,
      },
    });
  }
);

export const getAdminSellerDetails = catchAsync(
  async (req: Request, res: Response) => {
    const sellerId = String(req.params.id);
    const sellerObjectId = new Types.ObjectId(sellerId);
    const { listingsLimit, salesLimit } = adminSellerDetailsQuerySchema.parse(
      req.query
    );

    const seller = await User.findById(sellerId).select("-password").lean();
    if (!seller) {
      throw new AppError(404, "Seller not found");
    }

    const [
      applications,
      listings,
      sales,
      listingStatsAgg,
      salesStatsAgg,
      reviewStatsAgg,
    ] = await Promise.all([
      SellerApplication.find({ userId: sellerId })
        .populate("reviewedBy", "name email")
        .sort({ createdAt: -1 })
        .lean(),
      Listing.find({ sellerId })
        .select(
          "_id title price currency condition location status isFeatured views images categoryId createdAt updatedAt"
        )
        .populate("categoryId", "name slug")
        .sort({ createdAt: -1 })
        .limit(listingsLimit)
        .lean(),
      Order.find({ sellerId })
        .select(
          "_id buyerId sellerId listingId amount currency status paymentStatus shippingAddress phone createdAt updatedAt"
        )
        .populate("listingId", "title images price status")
        .populate("buyerId", "name email profileImage phone")
        .sort({ createdAt: -1 })
        .limit(salesLimit)
        .lean(),
      Listing.aggregate<{
        totalListings: number;
        activeListings: number;
        pendingListings: number;
        soldListings: number;
        rejectedListings: number;
        totalViews: number;
      }>([
        { $match: { sellerId: sellerObjectId } },
        {
          $group: {
            _id: null,
            totalListings: { $sum: 1 },
            activeListings: {
              $sum: {
                $cond: [{ $in: ["$status", ["approved", "active"]] }, 1, 0],
              },
            },
            pendingListings: {
              $sum: { $cond: [{ $eq: ["$status", "pending"] }, 1, 0] },
            },
            soldListings: {
              $sum: { $cond: [{ $eq: ["$status", "sold"] }, 1, 0] },
            },
            rejectedListings: {
              $sum: { $cond: [{ $eq: ["$status", "rejected"] }, 1, 0] },
            },
            totalViews: { $sum: { $ifNull: ["$views", 0] } },
          },
        },
        { $project: { _id: 0 } },
      ]),
      Order.aggregate<{
        totalSalesOrders: number;
        paidOrders: number;
        pendingShipments: number;
        shippedOrders: number;
        deliveredOrders: number;
        cancelledOrRefundedOrders: number;
        totalSalesAmount: number;
      }>([
        { $match: { sellerId: sellerObjectId } },
        {
          $group: {
            _id: null,
            totalSalesOrders: { $sum: 1 },
            paidOrders: {
              $sum: { $cond: [{ $eq: ["$paymentStatus", "paid"] }, 1, 0] },
            },
            pendingShipments: {
              $sum: {
                $cond: [
                  {
                    $and: [
                      { $eq: ["$paymentStatus", "paid"] },
                      { $eq: ["$status", "confirmed"] },
                    ],
                  },
                  1,
                  0,
                ],
              },
            },
            shippedOrders: {
              $sum: { $cond: [{ $eq: ["$status", "shipped"] }, 1, 0] },
            },
            deliveredOrders: {
              $sum: { $cond: [{ $eq: ["$status", "delivered"] }, 1, 0] },
            },
            cancelledOrRefundedOrders: {
              $sum: {
                $cond: [
                  { $in: ["$status", ["cancelled", "refunded"]] },
                  1,
                  0,
                ],
              },
            },
            totalSalesAmount: {
              $sum: {
                $cond: [{ $eq: ["$paymentStatus", "paid"] }, "$amount", 0],
              },
            },
          },
        },
        {
          $project: {
            _id: 0,
            totalSalesOrders: 1,
            paidOrders: 1,
            pendingShipments: 1,
            shippedOrders: 1,
            deliveredOrders: 1,
            cancelledOrRefundedOrders: 1,
            totalSalesAmount: { $round: ["$totalSalesAmount", 2] },
          },
        },
      ]),
      Review.aggregate<{
        averageRating: number;
        totalReviews: number;
      }>([
        { $match: { sellerId: sellerObjectId } },
        {
          $group: {
            _id: null,
            averageRating: { $avg: "$rating" },
            totalReviews: { $sum: 1 },
          },
        },
        {
          $project: {
            _id: 0,
            averageRating: { $round: ["$averageRating", 2] },
            totalReviews: 1,
          },
        },
      ]),
    ]);

    const listingStats = listingStatsAgg[0] ?? {
      totalListings: 0,
      activeListings: 0,
      pendingListings: 0,
      soldListings: 0,
      rejectedListings: 0,
      totalViews: 0,
    };

    const salesStats = salesStatsAgg[0] ?? {
      totalSalesOrders: 0,
      paidOrders: 0,
      pendingShipments: 0,
      shippedOrders: 0,
      deliveredOrders: 0,
      cancelledOrRefundedOrders: 0,
      totalSalesAmount: 0,
    };

    const reviewStats = reviewStatsAgg[0] ?? {
      averageRating: 0,
      totalReviews: 0,
    };

    sendResponse(res, 200, {
      message: "Seller details fetched successfully",
      data: {
        seller,
        applications,
        latestApplication: applications[0] ?? null,
        stats: {
          ...listingStats,
          ...salesStats,
          ...reviewStats,
        },
        listings,
        sales,
      },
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
      if (status === "paid" || status === "succeeded") {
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
          select:
            "_id amount status paymentStatus createdAt buyerId sellerId listingId",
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
        .select(
          "_id orderId reviewerId sellerId listingId rating comment createdAt"
        )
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
