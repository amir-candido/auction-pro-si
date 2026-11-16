import { EventBridgeClient, PutEventsCommand } from '@aws-sdk/client-eventbridge';

const eventBridge = new EventBridgeClient({});

export async function publishBroadcastWakeups(
  ids: unknown,
  requestId: string,
  log: (entry: Record<string, unknown>) => void,
): Promise<void> {
  const outboxIds = Array.isArray(ids)
    ? ids.filter((id): id is string => typeof id === 'string')
    : [];
  if (outboxIds.length === 0 || !process.env.BROADCAST_EVENT_BUS_NAME) return;
  try {
    await eventBridge.send(
      new PutEventsCommand({
        Entries: outboxIds.map((id) => ({
          Detail: JSON.stringify({ broadcast_outbox_id: id, request_id: requestId }),
          DetailType: 'broadcast_outbox_ready',
          EventBusName: process.env.BROADCAST_EVENT_BUS_NAME!,
          Source: 'auctionpro.broadcast',
        })),
      }),
    );
  } catch (error) {
    log({
      action: 'broadcast_wakeup.publish',
      error_code: error instanceof Error ? error.name : 'unknown',
      outbox_ids: outboxIds,
      request_id: requestId,
      result: 'error',
    });
  }
}
