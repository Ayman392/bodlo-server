import { Router } from "express";
import { verifyAuth } from "../../middlewares/auth.middleware.js";
import { validateRequest } from "../../middlewares/validateRequest.js";
import {
  getChatHistory,
  getConversationMessages,
  getMyConversations,
  sendMessage,
} from "./message.controller.js";
import {
  chatHistoryParamsSchema,
  chatHistoryQuerySchema,
  conversationIdParamSchema,
  sendMessageSchema,
} from "./message.validation.js";

const router = Router();

// List active conversations for the logged-in user (static route before params)
router.get("/conversations", verifyAuth, getMyConversations);

// Fetch chat history for authorized participants on a listing (legacy route)
router.get(
  "/:listingId/:otherUserId",
  verifyAuth,
  validateRequest({
    params: chatHistoryParamsSchema,
    query: chatHistoryQuerySchema,
  }),
  getChatHistory
);

// Fetch messages by deterministic conversationId and mark incoming read
router.get(
  "/:conversationId",
  verifyAuth,
  validateRequest({ params: conversationIdParamSchema }),
  getConversationMessages
);

// Send a message, save in MongoDB, and broadcast via Pusher
router.post(
  "/",
  verifyAuth,
  validateRequest({ body: sendMessageSchema }),
  sendMessage
);

export const messageRoutes = router;
