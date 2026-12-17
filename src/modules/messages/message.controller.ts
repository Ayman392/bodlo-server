import type { Request, Response } from "express";
import { Types } from "mongoose";
import { getChatChannelName, getPusherClient } from "../../config/pusher.js";
import { AppError } from "../../utils/AppError.js";
import { catchAsync } from "../../utils/catchAsync.js";
import { createNotification } from "../../utils/notification.js";
import { sendResponse } from "../../utils/sendResponse.js";
import { Listing } from "../listings/listing.model.js";
import { User } from "../users/user.model.js";
import { Message } from "./message.model.js";
import { chatHistoryQuerySchema } from "./message.validation.js";

export const getChatHistory = catchAsync(
  async (req: Request, res: Response) => {
    const currentUserId = req.user!.id;
    const listingId = String(req.params.listingId);
    const otherUserId = String(req.params.otherUserId);
    const { page, limit } = chatHistoryQuerySchema.parse(req.query);

    if (currentUserId === otherUserId) {
      throw new AppError(400, "Cannot fetch chat history with yourself");
    }

    const listing = await Listing.findById(listingId)
      .select("_id title price images sellerId status")
      .lean();

    if (!listing) {
      throw new AppError(404, "Listing not found");
    }

    const sellerId = listing.sellerId.toString();
    const isAuthorizedParticipant =
      req.user!.role === "admin" ||
      currentUserId === sellerId ||
      otherUserId === sellerId;

    if (!isAuthorizedParticipant) {
      throw new AppError(
        403,
        "You are not authorized to view messages for this conversation"
      );
    }

    const filter = {
      listingId: new Types.ObjectId(listingId),
      $or: [
        {
          senderId: new Types.ObjectId(currentUserId),
          receiverId: new Types.ObjectId(otherUserId),
        },
        {
          senderId: new Types.ObjectId(otherUserId),
          receiverId: new Types.ObjectId(currentUserId),
        },
      ],
    };

    const skip = (page - 1) * limit;

    const [messages, total] = await Promise.all([
      Message.find(filter)
        .populate("senderId", "name profileImage businessName")
        .populate("receiverId", "name profileImage businessName")
        .sort({ createdAt: 1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Message.countDocuments(filter),
    ]);

    const channelName = getChatChannelName(
      listingId,
      currentUserId,
      otherUserId
    );

    sendResponse(res, 200, {
      message: "Chat history fetched successfully",
      meta: {
        channelName,
        total,
        totalPages: Math.ceil(total / limit),
        currentPage: page,
        limit,
      },
      data: {
        listing,
        channelName,
        messages,
      },
    });
  }
);

export const getMyConversations = catchAsync(
  async (req: Request, res: Response) => {
    const userObjectId = new Types.ObjectId(req.user!.id);

    const conversations = await Message.aggregate([
      {
        $match: {
          $or: [{ senderId: userObjectId }, { receiverId: userObjectId }],
        },
      },
      { $sort: { createdAt: -1 } },
      {
        $addFields: {
          otherUserId: {
            $cond: [
              { $eq: ["$senderId", userObjectId] },
              "$receiverId",
              "$senderId",
            ],
          },
        },
      },
      {
        $group: {
          _id: {
            listingId: "$listingId",
            otherUserId: "$otherUserId",
          },
          lastMessage: { $first: "$text" },
          lastMessageAt: { $first: "$createdAt" },
          lastSenderId: { $first: "$senderId" },
          messageCount: { $sum: 1 },
        },
      },
      { $sort: { lastMessageAt: -1 } },
      {
        $lookup: {
          from: "listings",
          localField: "_id.listingId",
          foreignField: "_id",
          as: "listing",
        },
      },
      { $unwind: { path: "$listing", preserveNullAndEmptyArrays: true } },
      {
        $lookup: {
          from: "users",
          localField: "_id.otherUserId",
          foreignField: "_id",
          as: "otherUser",
        },
      },
      { $unwind: { path: "$otherUser", preserveNullAndEmptyArrays: true } },
      {
        $project: {
          _id: 0,
          listingId: "$_id.listingId",
          otherUserId: "$_id.otherUserId",
          lastMessage: 1,
          lastMessageAt: 1,
          lastSenderId: 1,
          messageCount: 1,
          listing: {
            _id: "$listing._id",
            title: "$listing.title",
            images: "$listing.images",
            price: "$listing.price",
            status: "$listing.status",
          },
          otherUser: {
            _id: "$otherUser._id",
            name: "$otherUser.name",
            profileImage: "$otherUser.profileImage",
            businessName: "$otherUser.businessName",
          },
        },
      },
    ]);

    const enriched = conversations.map((c) => ({
      ...c,
      channelName: getChatChannelName(
        String(c.listingId),
        req.user!.id,
        String(c.otherUserId)
      ),
    }));

    sendResponse(res, 200, {
      message: "Conversations fetched successfully",
      data: enriched,
    });
  }
);

export const sendMessage = catchAsync(async (req: Request, res: Response) => {
  const senderId = req.user!.id;
  const { listingId, receiverId, text } = req.body as {
    listingId: string;
    receiverId: string;
    text: string;
  };

  if (senderId === receiverId) {
    throw new AppError(400, "You cannot send a message to yourself");
  }

  const [listing, receiver] = await Promise.all([
    Listing.findById(listingId).select("_id title sellerId").lean(),
    User.findById(receiverId).select("_id name isBanned").lean(),
  ]);

  if (!listing) {
    throw new AppError(404, "Listing not found");
  }

  if (!receiver || receiver.isBanned) {
    throw new AppError(404, "Recipient user not found or unavailable");
  }

  const sellerId = listing.sellerId.toString();
  const isAuthorizedConversation =
    senderId === sellerId || receiverId === sellerId;

  if (!isAuthorizedConversation) {
    throw new AppError(
      403,
      "Chat on a listing must involve the listing's seller"
    );
  }

  const messageDoc = await Message.create({
    listingId,
    senderId,
    receiverId,
    text,
  });

  const populatedMessage = await Message.findById(messageDoc._id)
    .populate("senderId", "name profileImage businessName")
    .populate("receiverId", "name profileImage businessName")
    .lean();

  const channelName = getChatChannelName(listingId, senderId, receiverId);

  const pusher = getPusherClient();
  if (pusher) {
    try {
      await pusher.trigger(channelName, "new-message", {
        message: populatedMessage,
        channelName,
      });
    } catch (error) {
      console.error("[Bodlo Chat] Pusher trigger failed:", error);
    }
  } else {
    console.warn(
      `[Bodlo Chat] Pusher credentials not configured; skipped realtime broadcast on ${channelName}`
    );
  }

  await createNotification({
    userId: receiverId,
    type: "new_message",
    message: `${req.user!.name} sent you a message about "${listing.title}"`,
  });

  sendResponse(res, 201, {
    message: "Message sent successfully",
    meta: { channelName },
    data: populatedMessage,
  });
});
