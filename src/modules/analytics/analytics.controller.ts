import type { Request, Response } from "express";
import { Types } from "mongoose";
import { catchAsync } from "../../utils/catchAsync.js";
import { sendResponse } from "../../utils/sendResponse.js";
import { Listing } from "../listings/listing.model.js";
import { Order } from "../orders/order.model.js";
import { Payment } from "../payments/payment.model.js";
import { Review } from "../reviews/review.model.js";
import { SellerApplication } from "../sellerApplications/sellerApplication.model.js";
import { User } from "../users/user.model.js";

function getSixMonthsAgoDate(): Date {
  const date = new Date();
  date.setUTCDate(1);
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCMonth(date.getUTCMonth() - 5);
  return date;
}

function formatPeriodExpression(yearField: string, monthField: string) {
  return {
    $concat: [
      { $toString: yearField },
      "-",
      {
        $cond: [
          { $lt: [monthField, 10] },
          { $concat: ["0", { $toString: monthField }] },
          { $toString: monthField },
        ],
      },
    ],
  };
}

/**
 * GET /api/analytics/user
 * Buyer dashboard analytics computed entirely via MongoDB aggregation pipelines.
 */
export const getUserAnalytics = catchAsync(
  async (req: Request, res: Response) => {
    const userId = new Types.ObjectId(req.user!.id);

    const [orderStatsAgg, wishlistAgg, recentOrders, recentReviews] =
      await Promise.all([
        Order.aggregate([
          { $match: { buyerId: userId } },
          {
            $group: {
              _id: null,
              totalOrders: { $sum: 1 },
              totalSpent: {
                $sum: {
                  $cond: [{ $eq: ["$paymentStatus", "paid"] }, "$amount", 0],
                },
              },
              pendingOrders: {
                $sum: {
                  $cond: [{ $eq: ["$status", "pending"] }, 1, 0],
                },
              },
              confirmedOrders: {
                $sum: {
                  $cond: [{ $eq: ["$status", "confirmed"] }, 1, 0],
                },
              },
              shippedOrders: {
                $sum: {
                  $cond: [{ $eq: ["$status", "shipped"] }, 1, 0],
                },
              },
              deliveredOrders: {
                $sum: {
                  $cond: [{ $eq: ["$status", "delivered"] }, 1, 0],
                },
              },
            },
          },
          {
            $project: {
              _id: 0,
              totalOrders: 1,
              totalSpent: { $round: ["$totalSpent", 2] },
              pendingOrders: 1,
              confirmedOrders: 1,
              shippedOrders: 1,
              deliveredOrders: 1,
            },
          },
        ]),

        User.aggregate([
          { $match: { _id: userId } },
          {
            $project: {
              _id: 0,
              wishlistCount: { $size: { $ifNull: ["$wishlist", []] } },
            },
          },
        ]),

        Order.aggregate([
          { $match: { buyerId: userId } },
          { $sort: { createdAt: -1 } },
          { $limit: 5 },
          {
            $lookup: {
              from: "listings",
              localField: "listingId",
              foreignField: "_id",
              as: "listing",
            },
          },
          {
            $unwind: { path: "$listing", preserveNullAndEmptyArrays: true },
          },
          {
            $lookup: {
              from: "users",
              localField: "sellerId",
              foreignField: "_id",
              as: "seller",
            },
          },
          {
            $unwind: { path: "$seller", preserveNullAndEmptyArrays: true },
          },
          {
            $project: {
              _id: 1,
              amount: 1,
              status: 1,
              paymentStatus: 1,
              shippingAddress: 1,
              createdAt: 1,
              listing: {
                _id: "$listing._id",
                title: "$listing.title",
                images: "$listing.images",
                price: "$listing.price",
              },
              seller: {
                _id: "$seller._id",
                name: "$seller.name",
                businessName: "$seller.businessName",
              },
            },
          },
        ]),

        Review.aggregate([
          { $match: { reviewerId: userId } },
          { $sort: { createdAt: -1 } },
          { $limit: 5 },
          {
            $lookup: {
              from: "listings",
              localField: "listingId",
              foreignField: "_id",
              as: "listing",
            },
          },
          {
            $unwind: { path: "$listing", preserveNullAndEmptyArrays: true },
          },
          {
            $lookup: {
              from: "users",
              localField: "sellerId",
              foreignField: "_id",
              as: "seller",
            },
          },
          {
            $unwind: { path: "$seller", preserveNullAndEmptyArrays: true },
          },
          {
            $project: {
              _id: 1,
              orderId: 1,
              rating: 1,
              comment: 1,
              createdAt: 1,
              listing: {
                _id: "$listing._id",
                title: "$listing.title",
                images: "$listing.images",
              },
              seller: {
                _id: "$seller._id",
                name: "$seller.name",
                businessName: "$seller.businessName",
              },
            },
          },
        ]),
      ]);

    const orderStats = orderStatsAgg[0] ?? {
      totalOrders: 0,
      totalSpent: 0,
      pendingOrders: 0,
      confirmedOrders: 0,
      shippedOrders: 0,
      deliveredOrders: 0,
    };

    const wishlistCount = wishlistAgg[0]?.wishlistCount ?? 0;

    sendResponse(res, 200, {
      message: "User dashboard analytics fetched successfully",
      data: {
        ...orderStats,
        wishlistCount,
        recentOrders,
        recentReviews,
      },
    });
  }
);

/**
 * GET /api/analytics/seller
 * Approved seller dashboard analytics computed entirely via MongoDB aggregation pipelines.
 */
export const getSellerAnalytics = catchAsync(
  async (req: Request, res: Response) => {
    const sellerId = new Types.ObjectId(req.user!.id);
    const sixMonthsAgo = getSixMonthsAgoDate();

    const [
      listingsByStatusAgg,
      salesStatsAgg,
      monthlyRevenueTrend,
      ratingStatsAgg,
      paymentRevenueAgg,
      monthlyRevenue,
      orderStatusBreakdown,
      topListings,
      recentOrders,
    ] = await Promise.all([
      Listing.aggregate([
        { $match: { sellerId } },
        {
          $group: {
            _id: "$status",
            count: { $sum: 1 },
            totalViews: { $sum: "$views" },
          },
        },
        {
          $project: {
            _id: 0,
            status: "$_id",
            count: 1,
            totalViews: 1,
          },
        },
        { $sort: { count: -1 } },
      ]),

      Order.aggregate([
        { $match: { sellerId } },
        {
          $group: {
            _id: null,
            ordersReceived: { $sum: 1 },
            paidOrders: {
              $sum: {
                $cond: [{ $eq: ["$paymentStatus", "paid"] }, 1, 0],
              },
            },
            salesRevenue: {
              $sum: {
                $cond: [{ $eq: ["$paymentStatus", "paid"] }, "$amount", 0],
              },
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
              $sum: {
                $cond: [{ $eq: ["$status", "shipped"] }, 1, 0],
              },
            },
            deliveredOrders: {
              $sum: {
                $cond: [{ $eq: ["$status", "delivered"] }, 1, 0],
              },
            },
          },
        },
        {
          $project: {
            _id: 0,
            ordersReceived: 1,
            paidOrders: 1,
            salesRevenue: { $round: ["$salesRevenue", 2] },
            pendingShipments: 1,
            shippedOrders: 1,
            deliveredOrders: 1,
          },
        },
      ]),

      Order.aggregate([
        { $match: { sellerId, paymentStatus: "paid" } },
        {
          $group: {
            _id: {
              year: { $year: "$createdAt" },
              month: { $month: "$createdAt" },
            },
            revenue: { $sum: "$amount" },
            orders: { $sum: 1 },
          },
        },
        { $sort: { "_id.year": 1, "_id.month": 1 } },
        {
          $project: {
            _id: 0,
            year: "$_id.year",
            month: "$_id.month",
            period: formatPeriodExpression("$_id.year", "$_id.month"),
            revenue: { $round: ["$revenue", 2] },
            orders: 1,
          },
        },
      ]),

      Review.aggregate([
        { $match: { sellerId } },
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

      Payment.aggregate([
        { $match: { status: { $in: ["succeeded", "paid"] } } },
        {
          $lookup: {
            from: "orders",
            localField: "orderId",
            foreignField: "_id",
            as: "order",
          },
        },
        { $unwind: { path: "$order", preserveNullAndEmptyArrays: true } },
        {
          $match: {
            $or: [{ sellerId }, { "order.sellerId": sellerId }],
          },
        },
        {
          $group: {
            _id: null,
            totalRevenue: { $sum: "$amount" },
          },
        },
        { $project: { _id: 0, totalRevenue: { $round: ["$totalRevenue", 2] } } },
      ]),

      Order.aggregate([
        {
          $match: {
            sellerId,
            paymentStatus: "paid",
            createdAt: { $gte: sixMonthsAgo },
          },
        },
        {
          $group: {
            _id: {
              year: { $year: "$createdAt" },
              month: { $month: "$createdAt" },
            },
            revenue: { $sum: "$amount" },
            orders: { $sum: 1 },
          },
        },
        { $sort: { "_id.year": 1, "_id.month": 1 } },
        {
          $project: {
            _id: 0,
            period: formatPeriodExpression("$_id.year", "$_id.month"),
            revenue: { $round: ["$revenue", 2] },
            orders: 1,
          },
        },
      ]),

      Order.aggregate([
        { $match: { sellerId } },
        { $group: { _id: "$status", count: { $sum: 1 } } },
        { $project: { _id: 0, status: "$_id", count: 1 } },
        { $sort: { count: -1 } },
      ]),

      Listing.find({ sellerId })
        .select("_id title price views status isFeatured images createdAt")
        .sort({ views: -1 })
        .limit(5)
        .lean(),

      Order.aggregate([
        { $match: { sellerId } },
        { $sort: { createdAt: -1 } },
        { $limit: 5 },
        {
          $lookup: {
            from: "listings",
            localField: "listingId",
            foreignField: "_id",
            as: "listing",
          },
        },
        {
          $unwind: { path: "$listing", preserveNullAndEmptyArrays: true },
        },
        {
          $lookup: {
            from: "users",
            localField: "buyerId",
            foreignField: "_id",
            as: "buyer",
          },
        },
        {
          $unwind: { path: "$buyer", preserveNullAndEmptyArrays: true },
        },
        {
          $project: {
            _id: 1,
            listingId: "$listing._id",
            listingTitle: { $ifNull: ["$listing.title", "Untitled Listing"] },
            buyerName: { $ifNull: ["$buyer.name", "Unknown Buyer"] },
            amount: 1,
            paymentStatus: 1,
            status: 1,
            createdAt: 1,
          },
        },
      ]),
    ]);

    const totalListings = listingsByStatusAgg.reduce(
      (sum, item) => sum + (item.count as number),
      0
    );
    const totalViews = listingsByStatusAgg.reduce(
      (sum, item) => sum + (item.totalViews as number),
      0
    );

    const salesStats = salesStatsAgg[0] ?? {
      ordersReceived: 0,
      paidOrders: 0,
      salesRevenue: 0,
      pendingShipments: 0,
      shippedOrders: 0,
      deliveredOrders: 0,
    };

    const ratingStats = ratingStatsAgg[0] ?? {
      averageRating: 0,
      totalReviews: 0,
    };

    const countByListingStatus = (st: string) =>
      (listingsByStatusAgg.find((i) => i.status === st)?.count as number | undefined) ?? 0;

    const overview = {
      totalRevenue: paymentRevenueAgg[0]?.totalRevenue ?? salesStats.salesRevenue,
      totalOrders: salesStats.ordersReceived,
      pendingShipments: salesStats.pendingShipments,
      deliveredOrders: salesStats.deliveredOrders,
      activeListings: countByListingStatus("approved") + countByListingStatus("active"),
      soldListings: countByListingStatus("sold"),
      pendingListings: countByListingStatus("pending"),
      averageRating: ratingStats.averageRating,
      totalReviews: ratingStats.totalReviews,
    };

    sendResponse(res, 200, {
      message: "Seller dashboard analytics fetched successfully",
      data: {
        overview,
        totalListings,
        totalViews,
        listingsByStatus: listingsByStatusAgg,
        ...salesStats,
        ...ratingStats,
        monthlyRevenueTrend,
        monthlyRevenue,
        orderStatusBreakdown,
        topListings,
        recentOrders,
      },
    });
  }
);

/**
 * GET /api/analytics/admin
 * Platform-wide admin dashboard analytics computed via MongoDB aggregation pipelines.
 */
export const getAdminAnalytics = catchAsync(
  async (_req: Request, res: Response) => {
    const sixMonthsAgo = getSixMonthsAgoDate();

    const [
      usersByRoleAgg,
      sellersByStatusAgg,
      listingsByStatusAgg,
      ordersSummaryAgg,
      monthlyListingTrends,
      monthlyOrderTrends,
      popularCategories,
      sellerApplicationsByStatusAgg,
      sellerApplicationApprovalTrends,
      gmvAgg,
      monthlyRevenue,
      orderStatusBreakdown,
      topSellers,
    ] = await Promise.all([
      User.aggregate([
        {
          $group: {
            _id: "$role",
            count: { $sum: 1 },
            bannedCount: { $sum: { $cond: ["$isBanned", 1, 0] } },
          },
        },
        {
          $project: {
            _id: 0,
            role: "$_id",
            count: 1,
            bannedCount: 1,
          },
        },
        { $sort: { count: -1 } },
      ]),

      User.aggregate([
        {
          $match: {
            $or: [
              { role: "seller" },
              { sellerStatus: { $in: ["pending", "approved", "rejected"] } },
            ],
          },
        },
        {
          $group: {
            _id: { $ifNull: ["$sellerStatus", "unverified"] },
            count: { $sum: 1 },
          },
        },
        {
          $project: {
            _id: 0,
            status: "$_id",
            count: 1,
          },
        },
        { $sort: { count: -1 } },
      ]),

      Listing.aggregate([
        {
          $group: {
            _id: "$status",
            count: { $sum: 1 },
          },
        },
        {
          $project: {
            _id: 0,
            status: "$_id",
            count: 1,
          },
        },
        { $sort: { count: -1 } },
      ]),

      Order.aggregate([
        {
          $group: {
            _id: null,
            totalOrders: { $sum: 1 },
            paidOrders: {
              $sum: {
                $cond: [{ $eq: ["$paymentStatus", "paid"] }, 1, 0],
              },
            },
            totalRevenue: {
              $sum: {
                $cond: [{ $eq: ["$paymentStatus", "paid"] }, "$amount", 0],
              },
            },
            refundedOrders: {
              $sum: {
                $cond: [{ $eq: ["$status", "refunded"] }, 1, 0],
              },
            },
          },
        },
        {
          $project: {
            _id: 0,
            totalOrders: 1,
            paidOrders: 1,
            totalRevenue: { $round: ["$totalRevenue", 2] },
            refundedOrders: 1,
          },
        },
      ]),

      Listing.aggregate([
        {
          $group: {
            _id: {
              year: { $year: "$createdAt" },
              month: { $month: "$createdAt" },
            },
            listings: { $sum: 1 },
          },
        },
        { $sort: { "_id.year": 1, "_id.month": 1 } },
        {
          $project: {
            _id: 0,
            year: "$_id.year",
            month: "$_id.month",
            period: formatPeriodExpression("$_id.year", "$_id.month"),
            listings: 1,
          },
        },
      ]),

      Order.aggregate([
        {
          $group: {
            _id: {
              year: { $year: "$createdAt" },
              month: { $month: "$createdAt" },
            },
            orders: { $sum: 1 },
            revenue: {
              $sum: {
                $cond: [{ $eq: ["$paymentStatus", "paid"] }, "$amount", 0],
              },
            },
          },
        },
        { $sort: { "_id.year": 1, "_id.month": 1 } },
        {
          $project: {
            _id: 0,
            year: "$_id.year",
            month: "$_id.month",
            period: formatPeriodExpression("$_id.year", "$_id.month"),
            orders: 1,
            revenue: { $round: ["$revenue", 2] },
          },
        },
      ]),

      Listing.aggregate([
        {
          $group: {
            _id: "$categoryId",
            listingCount: { $sum: 1 },
            totalViews: { $sum: "$views" },
          },
        },
        {
          $lookup: {
            from: "categories",
            localField: "_id",
            foreignField: "_id",
            as: "category",
          },
        },
        {
          $unwind: { path: "$category", preserveNullAndEmptyArrays: true },
        },
        {
          $project: {
            _id: 0,
            categoryId: "$_id",
            name: { $ifNull: ["$category.name", "Uncategorized"] },
            listingCount: 1,
            totalViews: 1,
          },
        },
        { $sort: { listingCount: -1 } },
        { $limit: 10 },
      ]),

      SellerApplication.aggregate([
        {
          $group: {
            _id: "$status",
            count: { $sum: 1 },
          },
        },
        {
          $project: {
            _id: 0,
            status: "$_id",
            count: 1,
          },
        },
        { $sort: { count: -1 } },
      ]),

      SellerApplication.aggregate([
        {
          $group: {
            _id: {
              year: { $year: "$createdAt" },
              month: { $month: "$createdAt" },
            },
            total: { $sum: 1 },
            approved: {
              $sum: { $cond: [{ $eq: ["$status", "approved"] }, 1, 0] },
            },
            rejected: {
              $sum: { $cond: [{ $eq: ["$status", "rejected"] }, 1, 0] },
            },
            pending: {
              $sum: { $cond: [{ $eq: ["$status", "pending"] }, 1, 0] },
            },
          },
        },
        { $sort: { "_id.year": 1, "_id.month": 1 } },
        {
          $project: {
            _id: 0,
            year: "$_id.year",
            month: "$_id.month",
            period: formatPeriodExpression("$_id.year", "$_id.month"),
            total: 1,
            approved: 1,
            rejected: 1,
            pending: 1,
          },
        },
      ]),

      Payment.aggregate([
        { $match: { status: { $in: ["succeeded", "paid"] } } },
        { $group: { _id: null, totalGMV: { $sum: "$amount" } } },
        { $project: { _id: 0, totalGMV: { $round: ["$totalGMV", 2] } } },
      ]),

      Payment.aggregate([
        {
          $match: {
            status: { $in: ["succeeded", "paid"] },
            createdAt: { $gte: sixMonthsAgo },
          },
        },
        {
          $group: {
            _id: {
              year: { $year: "$createdAt" },
              month: { $month: "$createdAt" },
            },
            revenue: { $sum: "$amount" },
            orders: { $sum: 1 },
          },
        },
        { $sort: { "_id.year": 1, "_id.month": 1 } },
        {
          $project: {
            _id: 0,
            period: formatPeriodExpression("$_id.year", "$_id.month"),
            revenue: { $round: ["$revenue", 2] },
            orders: 1,
          },
        },
      ]),

      Order.aggregate([
        { $group: { _id: "$status", count: { $sum: 1 } } },
        { $project: { _id: 0, status: "$_id", count: 1 } },
        { $sort: { count: -1 } },
      ]),

      Payment.aggregate([
        { $match: { status: { $in: ["succeeded", "paid"] } } },
        {
          $lookup: {
            from: "orders",
            localField: "orderId",
            foreignField: "_id",
            as: "order",
          },
        },
        { $unwind: { path: "$order", preserveNullAndEmptyArrays: true } },
        {
          $addFields: {
            resolvedSellerId: { $ifNull: ["$sellerId", "$order.sellerId"] },
          },
        },
        { $match: { resolvedSellerId: { $ne: null } } },
        {
          $group: {
            _id: "$resolvedSellerId",
            totalSales: { $sum: "$amount" },
            orderCount: { $sum: 1 },
          },
        },
        { $sort: { totalSales: -1 } },
        { $limit: 5 },
        {
          $lookup: {
            from: "users",
            localField: "_id",
            foreignField: "_id",
            as: "seller",
          },
        },
        { $unwind: { path: "$seller", preserveNullAndEmptyArrays: true } },
        {
          $project: {
            _id: 0,
            sellerId: "$_id",
            name: "$seller.name",
            email: "$seller.email",
            location: "$seller.location",
            businessName: "$seller.businessName",
            totalSales: { $round: ["$totalSales", 2] },
            orderCount: 1,
          },
        },
      ]),
    ]);

    const totalUsers = usersByRoleAgg.reduce(
      (sum, item) => sum + (item.count as number),
      0
    );

    const totalSellers =
      (usersByRoleAgg.find((r) => r.role === "seller")?.count as number | undefined) ?? 0;

    const totalListings = listingsByStatusAgg.reduce(
      (sum, item) => sum + (item.count as number),
      0
    );

    const countListing = (st: string) =>
      (listingsByStatusAgg.find((i) => i.status === st)?.count as number | undefined) ?? 0;

    const pendingSellerApplicationsCount =
      (sellerApplicationsByStatusAgg.find((s) => s.status === "pending")
        ?.count as number | undefined) ?? 0;

    const ordersSummary = ordersSummaryAgg[0] ?? {
      totalOrders: 0,
      paidOrders: 0,
      totalRevenue: 0,
      refundedOrders: 0,
    };

    const overview = {
      totalGMV: gmvAgg[0]?.totalGMV ?? ordersSummary.totalRevenue,
      totalUsers,
      totalSellers,
      pendingSellerApplications: pendingSellerApplicationsCount,
      totalListings,
      pendingListings: countListing("pending"),
      approvedListings: countListing("approved") + countListing("active"),
      soldListings: countListing("sold"),
      totalOrders: ordersSummary.totalOrders,
    };

    sendResponse(res, 200, {
      message: "Admin dashboard analytics fetched successfully",
      data: {
        overview,
        totalUsers,
        usersByRole: usersByRoleAgg,
        sellersByStatus: sellersByStatusAgg,
        totalListings,
        listingsByStatus: listingsByStatusAgg,
        ...ordersSummary,
        monthlyListingTrends,
        monthlyOrderTrends,
        monthlyRevenue,
        popularCategories,
        categoryDistribution: popularCategories,
        orderStatusBreakdown,
        topSellers,
        sellerApplications: {
          pendingCount: pendingSellerApplicationsCount,
          byStatus: sellerApplicationsByStatusAgg,
          approvalTrends: sellerApplicationApprovalTrends,
        },
      },
    });
  }
);
