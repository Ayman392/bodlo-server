import { Router } from "express";
import { verifyAuth } from "../../middlewares/auth.middleware.js";
import { validateRequest } from "../../middlewares/validateRequest.js";
import {
  getChatHistory,
  getMyConversations,
  sendMessage,
} from "./message.controller.js";
import {
  chatHistoryParamsSchema,
  chatHistoryQuerySchema,
  sendMessageSchema,
} from "./message.validation.js";

const router = Router();

// List active conversations for the logged-in user
router.get("/conversations", verifyAuth, getMyConversations);

// Fetch chat history for authorized participants on a listing
router.get(
  "/:listingId/:otherUserId",
  verifyAuth,
  validateRequest({
    params: chatHistoryParamsSchema,
    query: chatHistoryQuerySchema,
  }),
  getChatHistory
);

// Send a message, save in MongoDB, and broadcast via Pusher
router.post(
  "/",
  verifyAuth,
  validateRequest({ body: sendMessageSchema }),
  sendMessage
);

export const messageRoutes = router;
