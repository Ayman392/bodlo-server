import type { Types } from "mongoose";
import { Notification } from "../modules/notifications/notification.model.js";

export async function createNotification(params: {
  userId: string | Types.ObjectId;
  type: string;
  title?: string;
  message: string;
  href?: string;
}): Promise<void> {
  await Notification.create({
    userId: params.userId,
    type: params.type,
    title: params.title,
    message: params.message,
    href: params.href,
  });
}

export async function createBulkNotifications(
  items: Array<{
    userId: string | Types.ObjectId;
    type: string;
    title?: string;
    message: string;
    href?: string;
  }>
): Promise<void> {
  if (items.length === 0) return;
  await Notification.insertMany(items);
}
