import Pusher from "pusher";
import { env } from "../config/env.js";

let pusherClient: Pusher | null = null;

function getPusher(): Pusher | null {
  const { appId, key, secret, cluster } = env.pusher;
  if (!appId || !key || !secret || !cluster) {
    return null;
  }

  if (!pusherClient) {
    pusherClient = new Pusher({
      appId,
      key,
      secret,
      cluster,
      useTLS: true,
    });
  }

  return pusherClient;
}

export function buildConversationId(
  userIdA: string,
  userIdB: string,
  listingId: string
): string {
  const sorted = [userIdA, userIdB].sort();
  return `${sorted[0]}_${sorted[1]}_${listingId}`;
}

export async function triggerPusherEvent(
  channel: string,
  event: string,
  data: unknown
): Promise<boolean> {
  const client = getPusher();
  if (!client) {
    console.warn(
      `[Bodlo Pusher] Credentials missing; skipped event "${event}" on channel "${channel}".`
    );
    return false;
  }

  try {
    await client.trigger(channel, event, data);
    return true;
  } catch (error) {
    console.error(
      `[Bodlo Pusher] Failed to trigger "${event}" on "${channel}":`,
      error
    );
    return false;
  }
}
