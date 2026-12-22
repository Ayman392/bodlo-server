import type { Request, Response } from "express";
import { Types } from "mongoose";
import { getChatChannelName } from "../../config/pusher.js";
import {
  buildConversationId,
  triggerPusherEvent,
} from "../../services/pusher.service.js";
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
        .populate("senderId", "name profileImage businessName isVerified")
        .populate("receiverId", "name profileImage businessName isVerified")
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
    const conversationId = buildConversationId(
      currentUserId,
      otherUserId,
      listingId
    );

    sendResponse(res, 200, {
      message: "Chat history fetched successfully",
      meta: {
        channelName,
        conversationId,
        total,
        totalPages: Math.ceil(total / limit),
        currentPage: page,
        limit,
      },
      data: {
        listing,
        channelName,
        conversationId,
        messages,
      },
    });
  }
);

export const getConversationMessages = catchAsync(
  async (req: Request, res: Response) => {
    const conversationId = String(req.params.conversationId);
    const parts = conversationId.split("_");

    if (parts.length !== 3) {
      throw new AppError(400, "Invalid conversationId format");
    }

    const [userA, userB, listingId] = parts;
    if (
      !Types.ObjectId.isValid(userA) ||
      !Types.ObjectId.isValid(userB) ||
      !Types.ObjectId.isValid(listingId)
    ) {
      throw new AppError(400, "Invalid conversationId identifiers");
    }

    const currentUserId = req.user!.id;
    const isParticipant =
      req.user!.role === "admin" ||
      currentUserId === userA ||
      currentUserId === userB;

    if (!isParticipant) {
      throw new AppError(
        403,
        "You are not authorized to access this conversation"
      );
    }

    const pairFilter = {
      $or: [
        { conversationId },
        {
          listingId: new Types.ObjectId(listingId),
          $or: [
            {
              senderId: new Types.ObjectId(userA),
              receiverId: new Types.ObjectId(userB),
            },
            {
              senderId: new Types.ObjectId(userB),
              receiverId: new Types.ObjectId(userA),
            },
          ],
        },
      ],
    };

    // Mark unread incoming messages as read
    await Message.updateMany(
      {
        ...pairFilter,
        receiverId: new Types.ObjectId(currentUserId),
        readAt: null,
      },
      { $set: { readAt: new Date() } }
    );

    const messages = await Message.find(pairFilter)
      .populate("senderId", "name profileImage businessName isVerified")
      .populate("receiverId", "name profileImage businessName isVerified")
      .sort({ createdAt: 1 })
      .lean();

    sendResponse(res, 200, {
      message: "Conversation messages fetched successfully",
      data: messages,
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
          computedConvId: {
            $ifNull: [
              "$conversationId",
              {
                $concat: [
                  {
                    $cond: [
                      {
                        $lt: [
                          { $toString: "$senderId" },
                          { $toString: "$receiverId" },
                        ],
                      },
                      { $toString: "$senderId" },
                      { $toString: "$receiverId" },
                    ],
                  },
                  "_",
                  {
                    $cond: [
                      {
                        $lt: [
                          { $toString: "$senderId" },
                          { $toString: "$receiverId" },
                        ],
                      },
                      { $toString: "$receiverId" },
                      { $toString: "$senderId" },
                    ],
                  },
                  "_",
                  { $toString: "$listingId" },
                ],
              },
            ],
          },
        },
      },
      {
        $group: {
          _id: "$computedConvId",
          listingId: { $first: "$listingId" },
          otherUserId: { $first: "$otherUserId" },
          lastMessage: { $first: "$text" },
          lastMessageAt: { $first: "$createdAt" },
          lastSenderId: { $first: "$senderId" },
          messageCount: { $sum: 1 },
          unreadCount: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $eq: ["$receiverId", userObjectId] },
                    { $eq: [{ $ifNull: ["$readAt", null] }, null] },
                  ],
                },
                1,
                0,
              ],
            },
          },
        },
      },
      { $sort: { lastMessageAt: -1 } },
      {
        $lookup: {
          from: "listings",
          localField: "listingId",
          foreignField: "_id",
          as: "listing",
        },
      },
      { $unwind: { path: "$listing", preserveNullAndEmptyArrays: true } },
      {
        $lookup: {
          from: "users",
          localField: "otherUserId",
          foreignField: "_id",
          as: "otherUser",
        },
      },
      { $unwind: { path: "$otherUser", preserveNullAndEmptyArrays: true } },
      {
        $project: {
          _id: 0,
          conversationId: "$_id",
          listingId: 1,
          otherUserId: 1,
          lastMessage: 1,
          lastMessageAt: 1,
          lastSenderId: 1,
          messageCount: 1,
          unreadCount: 1,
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
            isVerified: "$otherUser.isVerified",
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

  const conversationId = buildConversationId(senderId, receiverId, listingId);

  const messageDoc = await Message.create({
    conversationId,
    listingId,
    senderId,
    receiverId,
    text,
    readAt: null,
  });

  const populatedMessage = await Message.findById(messageDoc._id)
    .populate("senderId", "name profileImage businessName isVerified")
    .populate("receiverId", "name profileImage businessName isVerified")
    .lean();

  const legacyChannelName = getChatChannelName(listingId, senderId, receiverId);

  await Promise.all([
    triggerPusherEvent(`chat-${conversationId}`, "new-message", {
      message: populatedMessage,
      conversationId,
    }),
    triggerPusherEvent(legacyChannelName, "new-message", {
      message: populatedMessage,
      channelName: legacyChannelName,
    }),
    triggerPusherEvent(`user-${receiverId}`, "notification", {
      title: "New Message",
      description: `${req.user!.name} sent you a message about "${listing.title}"`,
      href: "/dashboard/messages",
      conversationId,
    }),
  ]);

  await createNotification({
    userId: receiverId,
    type: "new_message",
    title: "New Message",
    href: "/dashboard/messages",
    message: `${req.user!.name} sent you a message about "${listing.title}"`,
  });

  sendResponse(res, 201, {
    message: "Message sent successfully",
    meta: { channelName: legacyChannelName, conversationId },
    data: populatedMessage,
  });
});
