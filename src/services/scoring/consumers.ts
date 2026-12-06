import type { PrismaClient } from '../../generated/scoring/client';
import { runOnce } from '../../shared/messaging/inbox';
import type { RabbitBus } from '../../shared/messaging/rabbit';
import type { ObjectionService } from './domain/ObjectionService';
import type { ScoringService } from './domain/ScoringService';

const CONFIRMED = 'application.confirmed.v1';
const SEAT = 'seat.allocated.v1';
const PAID = 'payment.succeeded.v1';

/** Candidates (userId, date of birth, shift) and objection fee payments. Each applied once (inbox). */
export async function startConsumers(bus: RabbitBus, db: PrismaClient, scoring: ScoringService, objections: ObjectionService): Promise<void> {
  await bus.consume({ queue: 'scoring.candidates', bindings: [CONFIRMED, SEAT], prefetch: 50 }, async (msg) => {
    await runOnce(db, 'scoring.candidates', msg.messageId, (tx) =>
      msg.type === CONFIRMED ? scoring.onCandidateConfirmed(tx, msg.payload) : scoring.onSeatAllocated(tx, msg.payload));
  });
  await bus.consume({ queue: 'scoring.payments', bindings: [PAID], prefetch: 50 }, async (msg) => {
    if (msg.payload.purpose !== 'OBJECTION_FEE') return; // application fees belong to the application service
    await runOnce(db, 'scoring.objection-fee', msg.messageId, (tx) => objections.onFeePaid(tx, msg.payload.referenceId));
  });
}
