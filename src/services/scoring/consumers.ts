import type { PrismaClient } from '../../generated/scoring/client';
import { runOnce } from '../../shared/messaging/inbox';
import type { RabbitBus } from '../../shared/messaging/rabbit';
import type { ScoringService } from './domain/ScoringService';

const CONFIRMED = 'application.confirmed.v1';
const SEAT = 'seat.allocated.v1';

/** Who is a candidate (userId) and which shift they sit. Applied once per message (inbox). */
export async function startConsumers(bus: RabbitBus, db: PrismaClient, service: ScoringService): Promise<void> {
  await bus.consume({ queue: 'scoring.candidates', bindings: [CONFIRMED, SEAT], prefetch: 50 }, async (msg) => {
    await runOnce(db, 'scoring.candidates', msg.messageId, (tx) =>
      msg.type === CONFIRMED ? service.onCandidateConfirmed(tx, msg.payload) : service.onSeatAllocated(tx, msg.payload));
  });
}
