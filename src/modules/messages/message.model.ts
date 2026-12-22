import mongoose, { Schema, type Document, type Model, type Types } from "mongoose";

export interface IMessage extends Document {
  conversationId?: string;
  listingId: Types.ObjectId;
  senderId: Types.ObjectId;
  receiverId: Types.ObjectId;
  text: string;
  readAt?: Date | null;
  createdAt: Date;
}

const messageSchema = new Schema<IMessage>(
  {
    conversationId: {
      type: String,
      trim: true,
      index: true,
    },
    listingId: {
      type: Schema.Types.ObjectId,
      ref: "Listing",
      required: true,
    },
    senderId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    receiverId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    text: {
      type: String,
      required: true,
      trim: true,
    },
    readAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    collection: "messages",
  }
);

messageSchema.index({ conversationId: 1, createdAt: 1 });
messageSchema.index({ listingId: 1, senderId: 1, receiverId: 1, createdAt: 1 });
messageSchema.index({ receiverId: 1, readAt: 1, createdAt: -1 });

export const Message: Model<IMessage> =
  (mongoose.models.Message as Model<IMessage>) ||
  mongoose.model<IMessage>("Message", messageSchema, "messages");
