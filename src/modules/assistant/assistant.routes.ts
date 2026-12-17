import { Router } from "express";
import { validateRequest } from "../../middlewares/validateRequest.js";
import { chatWithBodloAssistant } from "./assistant.controller.js";
import { assistantChatSchema } from "./assistant.validation.js";

const router = Router();

router.post(
  "/chat",
  validateRequest({ body: assistantChatSchema }),
  chatWithBodloAssistant
);

export const assistantRoutes = router;
