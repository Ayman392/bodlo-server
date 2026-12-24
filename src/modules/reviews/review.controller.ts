import type { Request, Response } from "express";
import { Types } from "mongoose";
import { AppError } from "../../utils/AppError.js";
import { catchAsync } from "../../utils/catchAsync.js";
import { createNotification } from "../../utils/notification.js";
import { sendResponse } from "../../utils/sendResponse.js";
import { Order } from "../orders/order.model.js";
import { Review } from "./review.model.js";
import { listReviewsQuerySchema } from "./review.validation.js";

export const createReview = catchAsync(async (req: Request, res: Response) => {
  const reviewerId = req.user!.id;
  const { orderId, rating, comment } = req.body as {
    orderId: string;
    rating: number;
    comment?: string;
  };

  const order = await Order.findById(orderId);
  if (!order) {
    throw new AppError(404, "Order not found");
  }

  if (order.buyerId.toString() !== reviewerId) {
    throw new AppError(
      403,
      "Only the buyer who placed this order can submit a review"
    );
  }

  if (order.paymentStatus !== "paid" || order.status !== "delivered") {
    throw new AppError(400, "You can only review delivered orders.");
  }

  const existingReview = await Review.exists({ orderId: order._id });
  if (existingReview) {
    throw new AppError(409, "A review has already been submitted for this order");
  }

  const review = await Review.create({
    orderId: order._id,
    reviewerId,
    sellerId: order.sellerId,
    listingId: order.listingId,
    rating,
    comment: comment ?? "",
  });

  await createNotification({
    userId: order.sellerId,
    type: "new_review",
    title: "New Review Received",
    href: "/dashboard/seller",
    message: `You received a new ${rating}-star review on Bodlo!`,
  });

  sendResponse(res, 201, {
    message: "Review submitted successfully",
    data: review,
  });
});

export const getFeaturedReviews = catchAsync(
  async (req: Request, res: Response) => {
    const rawLimit = Number(req.query.limit);
    const limit = Number.isFinite(rawLimit)
      ? Math.min(12, Math.max(1, Math.floor(rawLimit)))
      : 6;

    const reviews = await Review.find({ rating: { $gte: 4 } })
      .populate("reviewerId", "name profileImage image location")
      .populate("listingId", "title")
      .sort({ rating: -1, createdAt: -1 })
      .limit(limit)
      .lean();

    const data = reviews.map((review) => {
      const reviewer =
        typeof review.reviewerId === "object" && review.reviewerId !== null
          ? (review.reviewerId as {
              name?: string;
              profileImage?: string;
              image?: string;
              location?: string;
            })
          : null;
      const listing =
        typeof review.listingId === "object" && review.listingId !== null
          ? (review.listingId as { title?: string })
          : null;

      return {
        _id: review._id,
        rating: review.rating,
        comment: review.comment || "",
        createdAt: review.createdAt,
        reviewer: {
          name: reviewer?.name || "Bodlo Member",
          avatar: reviewer?.profileImage || reviewer?.image || "",
          location: reviewer?.location || "Bangladesh",
        },
        listingTitle: listing?.title || "",
      };
    });

    sendResponse(res, 200, {
      message: "Featured reviews fetched successfully",
      data,
    });
  }
);

export const getSellerReviews = catchAsync(
  async (req: Request, res: Response) => {
    const sellerId = String(req.params.sellerId);
    const { rating, page, limit } = listReviewsQuerySchema.parse(req.query);

    const sellerObjectId = new Types.ObjectId(sellerId);
    const filter: Record<string, unknown> = { sellerId: sellerObjectId };
    if (rating !== undefined) {
      filter.rating = rating;
    }

    const skip = (page - 1) * limit;

    const [reviews, total, summaryAgg] = await Promise.all([
      Review.find(filter)
        .populate("reviewerId", "name profileImage")
        .populate("listingId", "title images price")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Review.countDocuments(filter),
      Review.aggregate([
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

    const summary = summaryAgg[0] ?? { averageRating: 0, totalReviews: 0 };

    res.status(200).json({
      success: true,
      message: "Seller reviews fetched successfully",
      meta: {
        total,
        totalPages: Math.ceil(total / limit),
        currentPage: page,
        limit,
        ...summary,
      },
      stats: summary,
      data: reviews,
    });
  }
);

export const getListingReviews = catchAsync(
  async (req: Request, res: Response) => {
    const listingId = String(req.params.listingId);
    const { rating, page, limit } = listReviewsQuerySchema.parse(req.query);

    const listingObjectId = new Types.ObjectId(listingId);
    const filter: Record<string, unknown> = { listingId: listingObjectId };
    if (rating !== undefined) {
      filter.rating = rating;
    }

    const skip = (page - 1) * limit;

    const [reviews, total, summaryAgg] = await Promise.all([
      Review.find(filter)
        .populate("reviewerId", "name profileImage")
        .populate("sellerId", "name businessName profileImage")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Review.countDocuments(filter),
      Review.aggregate([
        { $match: { listingId: listingObjectId } },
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

    const summary = summaryAgg[0] ?? { averageRating: 0, totalReviews: 0 };

    res.status(200).json({
      success: true,
      message: "Listing reviews fetched successfully",
      meta: {
        total,
        totalPages: Math.ceil(total / limit),
        currentPage: page,
        limit,
      },
      stats: summary,
      data: reviews,
    });
  }
);

export const getMyReviews = catchAsync(async (req: Request, res: Response) => {
  const { scope, page, limit } = listReviewsQuerySchema.parse(req.query);
  const skip = (page - 1) * limit;

  const filter =
    scope === "received"
      ? { sellerId: req.user!.id }
      : { reviewerId: req.user!.id };

  const [reviews, total] = await Promise.all([
    Review.find(filter)
      .populate("reviewerId", "name profileImage")
      .populate("sellerId", "name businessName profileImage")
      .populate("listingId", "title images price")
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
});

export const listReviewsAdmin = catchAsync(
  async (req: Request, res: Response) => {
    const { rating, sellerId, page, limit } = listReviewsQuerySchema.parse(
      req.query
    );

    const filter: Record<string, unknown> = {};
    if (rating !== undefined) filter.rating = rating;
    if (sellerId) filter.sellerId = sellerId;

    const skip = (page - 1) * limit;

    const [reviews, total] = await Promise.all([
      Review.find(filter)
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
      message: "All reviews fetched successfully",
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

export const deleteReviewAdmin = catchAsync(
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
