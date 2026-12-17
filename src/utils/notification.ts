import type { Types } from "mongoose";
import { Notification } from "../modules/notifications/notification.model.js";

export async function createNotification(params: {
  userId: string | Types.ObjectId;
  type: string;
  message: string;
}): Promise<void> {
  await Notification.create({
    userId: params.userId,
    type: params.type,
    message: params.message,
  });
}

export async function createBulkNotifications(
  items: Array<{
    userId: string | Types.ObjectId;
    type: string;
    message: string;
  }>
): Promise<void> {
  if (items.length === 0) return;
  await Notification.insertMany(items);
}
