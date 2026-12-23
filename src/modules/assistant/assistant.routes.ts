import { Router } from "express";
import { aiChatLimiter } from "../../middlewares/rateLimiter.js";
import { validateRequest } from "../../middlewares/validateRequest.js";
import { chatWithBodloAssistant } from "./assistant.controller.js";
import { assistantChatSchema } from "./assistant.validation.js";

const router = Router();

router.post(
  "/chat",
  aiChatLimiter,
  validateRequest({ body: assistantChatSchema }),
  chatWithBodloAssistant
);

export const assistantRoutes = router;
