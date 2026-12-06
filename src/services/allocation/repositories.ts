import { randomUUID } from 'node:crypto';
import type { AllocationRun, Prisma, PrismaClient, SeatAllocation } from '../../generated/allocation/client';
import { currentTraceId } from '../../shared/logger';
import type { AllocationResult, CandidateInput, CentreInput } from './domain/allocate';

export type Tx = Prisma.TransactionClient;

const CHUNK = 5000; // rows per INSERT: big enough to be fast, small enough for one statement

export interface OverfilledSlot {
  centre_id: string;
  shift: number;
  used: number;
  capacity: number;
}

/** Database access only, no business rules. */
export class AllocationRepository {
  constructor(readonly db: PrismaClient) {}

  transaction<T>(fn: (tx: Tx) => Promise<T>, timeoutMs = 15_000): Promise<T> {
    return this.db.$transaction(fn, { timeout: timeoutMs, maxWait: 10_000 });
  }

  /** Idempotent: a repeated or newer event for the same application overwrites the row. */
  async upsertCandidate(tx: Tx, c: CandidateInput): Promise<void> {
    const data = { districts: c.districts, needsAccessibility: c.needsAccessibility, needsScribe: c.needsScribe, submittedAt: c.submittedAt };
    await tx.candidate.upsert({ where: { applicationId: c.applicationId }, create: { applicationId: c.applicationId, ...data }, update: data });
  }

  loadCandidates(): Promise<CandidateInput[]> {
    return this.db.candidate.findMany({
      select: { applicationId: true, districts: true, needsAccessibility: true, needsScribe: true, submittedAt: true },
    });
  }

  loadCentres(): Promise<(CentreInput & { name: string })[]> {
    return this.db.centre.findMany();
  }

  centreCount(): Promise<number> {
    return this.db.centre.count();
  }

  async createCentres(centres: CentreInput[]): Promise<void> {
    await this.db.centre.createMany({ data: centres.map((c) => ({ ...c, name: `Centre ${c.code}` })), skipDuplicates: true });
  }

  /** Throws Prisma P2002 if another run is already queued/running (partial unique index). */
  async createRunWithEvent(mode: string, allowShortfall: boolean, eventType: string): Promise<AllocationRun> {
    return this.transaction(async (tx) => {
      const run = await tx.allocationRun.create({ data: { mode, allowShortfall } });
      await tx.outbox.create({ data: { id: randomUUID(), type: eventType, payload: { runId: run.id }, traceId: currentTraceId() } });
      return run;
    });
  }

  getRun(id: string): Promise<AllocationRun | null> {
    return this.db.allocationRun.findUnique({ where: { id } });
  }

  latestCommitted(): Promise<AllocationRun | null> {
    return this.db.allocationRun.findFirst({ where: { mode: 'commit', status: 'DONE' }, orderBy: { createdAt: 'desc' } });
  }

  async markRunning(id: string): Promise<void> {
    await this.db.allocationRun.updateMany({ where: { id, status: { in: ['QUEUED', 'RUNNING'] } }, data: { status: 'RUNNING' } });
  }

  async finishRun(db: Tx | PrismaClient, id: string, data: Prisma.AllocationRunUpdateInput): Promise<void> {
    await db.allocationRun.update({ where: { id }, data: { ...data, status: 'DONE' } });
  }

  async failRun(id: string, error: string, at: Date): Promise<void> {
    await this.db.allocationRun.update({ where: { id }, data: { status: 'FAILED', error, finishedAt: at } });
  }

  /** Serialises seat writers: any other transaction taking this lock waits until we commit. */
  async lockSeats(tx: Tx): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(4242)`; // returns void, so execute (not query)
  }

  /** Replaces all seats with this run's result. Inserts in chunks: O(N / CHUNK) statements. */
  async replaceSeats(tx: Tx, runId: string, result: AllocationResult): Promise<void> {
    await tx.seatAllocation.deleteMany({});
    await tx.unallocated.deleteMany({});
    for (let i = 0; i < result.seats.length; i += CHUNK) {
      await tx.seatAllocation.createMany({ data: result.seats.slice(i, i + CHUNK).map((s) => ({ ...s, runId })) });
    }
    for (let i = 0; i < result.unplaced.length; i += CHUNK) {
      await tx.unallocated.createMany({ data: result.unplaced.slice(i, i + CHUNK).map((u) => ({ ...u, runId })) });
    }
  }

  /**
   * Invariant 2 checked by the database itself before commit: no centre-shift holds more people
   * (candidates + scribes) than seats, and no seat number is beyond capacity.
   */
  overfilled(tx: Tx): Promise<OverfilledSlot[]> {
    return tx.$queryRaw<OverfilledSlot[]>`
      SELECT s.centre_id, s.shift,
             (COUNT(*) + COUNT(s.scribe_seat_no))::int AS used, c.seats_per_shift AS capacity
      FROM seat_allocations s JOIN centres c ON c.id = s.centre_id
      GROUP BY s.centre_id, s.shift, c.seats_per_shift
      HAVING COUNT(*) + COUNT(s.scribe_seat_no) > c.seats_per_shift
          OR MAX(COALESCE(s.scribe_seat_no, s.seat_no)) > c.seats_per_shift
      LIMIT 10`;
  }

  async addOutboxBatch(tx: Tx, type: string, payloads: object[]): Promise<void> {
    const traceId = currentTraceId();
    for (let i = 0; i < payloads.length; i += CHUNK) {
      await tx.outbox.createMany({
        data: payloads.slice(i, i + CHUNK).map((payload) => ({ id: randomUUID(), type, payload, traceId })),
      });
    }
  }

  seatOf(applicationId: string): Promise<SeatAllocation | null> {
    return this.db.seatAllocation.findUnique({ where: { applicationId } });
  }
}
