import Pusher from "pusher";
import { env } from "./env.js";

let pusherInstance: Pusher | null = null;

export function getPusherClient(): Pusher | null {
  if (
    !env.pusher.appId ||
    !env.pusher.key ||
    !env.pusher.secret ||
    !env.pusher.cluster
  ) {
    return null;
  }

  if (!pusherInstance) {
    pusherInstance = new Pusher({
      appId: env.pusher.appId,
      key: env.pusher.key,
      secret: env.pusher.secret,
      cluster: env.pusher.cluster,
      useTLS: true,
    });
  }

  return pusherInstance;
}

export function getChatChannelName(
  listingId: string,
  userIdA: string,
  userIdB: string
): string {
  const sortedIds = [userIdA, userIdB].sort().join("-");
  return `chat-${listingId}-${sortedIds}`;
}
