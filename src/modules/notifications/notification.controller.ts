import type { Request, Response } from "express";
import { AppError } from "../../utils/AppError.js";
import { catchAsync } from "../../utils/catchAsync.js";
import { sendResponse } from "../../utils/sendResponse.js";
import { Notification } from "./notification.model.js";
import { listNotificationsQuerySchema } from "./notification.validation.js";

export const getMyNotifications = catchAsync(
  async (req: Request, res: Response) => {
    const userId = req.user!.id;
    const { unreadOnly, page, limit } = listNotificationsQuerySchema.parse(
      req.query
    );

    const filter: Record<string, unknown> = { userId };
    if (unreadOnly === "true") {
      filter.isRead = false;
    }

    const skip = (page - 1) * limit;

    const [notifications, total, unreadCount] = await Promise.all([
      Notification.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Notification.countDocuments(filter),
      Notification.countDocuments({ userId, isRead: false }),
    ]);

    res.status(200).json({
      success: true,
      message: "Notifications fetched successfully",
      unreadCount,
      meta: {
        total,
        totalPages: Math.ceil(total / limit),
        currentPage: page,
        limit,
        unreadCount,
      },
      data: notifications,
    });
  }
);

export const markNotificationRead = catchAsync(
  async (req: Request, res: Response) => {
    const id = String(req.params.id);
    const userId = req.user!.id;

    const notification = await Notification.findOneAndUpdate(
      { _id: id, userId },
      { $set: { isRead: true } },
      { new: true }
    ).lean();

    if (!notification) {
      throw new AppError(404, "Notification not found");
    }

    sendResponse(res, 200, {
      message: "Notification marked as read",
      data: notification,
    });
  }
);

export const markAllNotificationsRead = catchAsync(
  async (req: Request, res: Response) => {
    const result = await Notification.updateMany(
      { userId: req.user!.id, isRead: false },
      { $set: { isRead: true } }
    );

    sendResponse(res, 200, {
      message: "All notifications marked as read",
      data: { modifiedCount: result.modifiedCount },
    });
  }
);
