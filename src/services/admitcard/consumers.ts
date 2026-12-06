import type { PrismaClient } from '../../generated/admitcard/client';
import { runOnce } from '../../shared/messaging/inbox';
import type { RabbitBus } from '../../shared/messaging/rabbit';
import type { AdmitCardService } from './domain/AdmitCardService';

const CONFIRMED = 'application.confirmed.v1';
const PHOTO = 'application.photo_updated.v1';
const SEAT = 'seat.allocated.v1';

/** Candidate details, photo changes and seats. Each message is applied once (inbox). */
export async function startConsumers(bus: RabbitBus, db: PrismaClient, service: AdmitCardService): Promise<void> {
  await bus.consume({ queue: 'admitcard.events', bindings: [CONFIRMED, PHOTO, SEAT], prefetch: 20 }, async (msg) => {
    await runOnce(db, 'admitcard.events', msg.messageId, (tx) => {
      switch (msg.type) {
        case CONFIRMED: return service.onCandidateConfirmed(tx, msg.payload);
        case PHOTO: return service.onPhotoUpdated(tx, msg.payload);
        case SEAT: return service.onSeatAllocated(tx, msg.payload);
        default: throw new Error(`unexpected event type ${msg.type}`);
      }
    });
  });
}
