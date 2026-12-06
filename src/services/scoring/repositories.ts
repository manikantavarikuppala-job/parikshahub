import { randomUUID } from 'node:crypto';
import type { AnswerKey, NormalisationRun, Prisma, PrismaClient, RescoreRun, Sheet, SheetStatus } from '../../generated/scoring/client';
import { currentTraceId } from '../../shared/logger';
import type { RankedRow, RawRow } from './domain/normalise';

export type Tx = Prisma.TransactionClient;
type Db = Tx | PrismaClient;

const CHUNK = 5000;

/** Database access only, no business rules. */
export class ScoringRepository {
  constructor(readonly db: PrismaClient) {}

  transaction<T>(fn: (tx: Tx) => Promise<T>, timeoutMs = 30_000): Promise<T> {
    return this.db.$transaction(fn, { timeout: timeoutMs, maxWait: 10_000 });
  }

  // ---------- candidates (from events) ----------
  async setCandidateUser(tx: Tx, applicationId: string, userId: string, dob: Date | null): Promise<void> {
    await tx.examCandidate.upsert({ where: { applicationId }, create: { applicationId, userId, dob }, update: { userId, dob } });
  }

  /** Dates of birth (YYYY-MM-DD) for the merit tie-break. One query for all candidates. */
  async dobs(): Promise<Map<string, string>> {
    const rows = await this.db.examCandidate.findMany({ where: { dob: { not: null } }, select: { applicationId: true, dob: true } });
    return new Map(rows.map((r) => [r.applicationId, r.dob!.toISOString().slice(0, 10)]));
  }

  /** One page of a normalisation run in merit order (keyset on rank), with what result lookups need. */
  meritPage(runId: string, afterRank: number, limit: number) {
    return this.db.$queryRaw<{ application_id: string; user_id: string | null; dob: string | null; shift: number; raw: string; normalised: string; rank: number }[]>`
      SELECT n.application_id, c.user_id, to_char(c.dob, 'YYYY-MM-DD') AS dob, n.shift, n.raw::text, n.normalised::text, n.rank
      FROM normalised_scores n LEFT JOIN exam_candidates c ON c.application_id = n.application_id
      WHERE n.run_id = ${runId} AND n.rank > ${afterRank}
      ORDER BY n.rank LIMIT ${limit}`;
  }

  normalisationByVersion(version: number) {
    return this.db.normalisationRun.findUnique({ where: { version } });
  }

  async setCandidateShift(tx: Tx, applicationId: string, shift: number): Promise<void> {
    await tx.examCandidate.upsert({ where: { applicationId }, create: { applicationId, shift }, update: { shift } });
  }

  candidate(applicationId: string) {
    return this.db.examCandidate.findUnique({ where: { applicationId } });
  }

  candidateByUser(userId: string) {
    return this.db.examCandidate.findUnique({ where: { userId } });
  }

  roster(limit: number) {
    return this.db.examCandidate.findMany({ where: { shift: { not: null } }, orderBy: { applicationId: 'asc' }, take: limit });
  }

  // ---------- batches and sheets ----------
  async createBatch(id: string, hubId: string, expected: number): Promise<void> {
    await this.db.uploadBatch.upsert({ where: { id }, create: { id, hubId, expected }, update: {} });
  }

  getBatch(id: string) {
    return this.db.uploadBatch.findUnique({ where: { id } });
  }

  async receivedSheetIds(batchId: string): Promise<string[]> {
    const rows = await this.db.sheet.findMany({ where: { batchId }, select: { id: true }, orderBy: { id: 'asc' } });
    return rows.map((r) => r.id);
  }

  getSheet(id: string): Promise<Sheet | null> {
    return this.db.sheet.findUnique({ where: { id } });
  }

  /** True if this call stored the sheet; false if a sheet with this barcode already existed. */
  async insertSheet(tx: Tx, s: { id: string; batchId: string; imageKey: string; contentHash: string }): Promise<boolean> {
    const n = await tx.$executeRaw`
      INSERT INTO sheets (id, batch_id, image_key, content_hash) VALUES (${s.id}, ${s.batchId}, ${s.imageKey}, ${s.contentHash})
      ON CONFLICT (id) DO NOTHING`;
    return n === 1;
  }

  async updateSheet(db: Db, id: string, data: Prisma.SheetUpdateInput): Promise<void> {
    await db.sheet.update({ where: { id }, data });
  }

  async markScored(tx: Tx, ids: string[]): Promise<void> {
    await tx.sheet.updateMany({ where: { id: { in: ids } }, data: { status: 'SCORED' } });
  }

  /** Keyset pagination by id: each chunk is an index range scan, no OFFSET. */
  sheetsForScoring(shift: number, afterId: string, limit: number) {
    return this.db.sheet.findMany({
      where: { shift, status: { in: ['READ', 'SCORED'] }, id: { gt: afterId } },
      orderBy: { id: 'asc' },
      take: limit,
      select: { id: true, applicationId: true, shift: true, responses: true },
    });
  }

  countByStatus(statuses: SheetStatus[]): Promise<number> {
    return this.db.sheet.count({ where: { status: { in: statuses } } });
  }

  reviewQueue(limit: number) {
    return this.db.sheet.findMany({ where: { status: 'NEEDS_REVIEW' }, orderBy: { receivedAt: 'asc' }, take: limit, select: { id: true, batchId: true, reviewReason: true, receivedAt: true } });
  }

  latestSheetOf(applicationId: string) {
    return this.db.sheet.findFirst({ where: { applicationId, status: 'SCORED' }, orderBy: { receivedAt: 'desc' } });
  }

  // ---------- answer keys ----------
  latestKey(db: Db, shift: number): Promise<AnswerKey | null> {
    return db.answerKey.findFirst({ where: { shift }, orderBy: { version: 'desc' } });
  }

  keyById(id: string): Promise<AnswerKey | null> {
    return this.db.answerKey.findUnique({ where: { id } });
  }

  async createKey(tx: Tx, shift: number, answers: string[][], dropped: number[], note: string): Promise<AnswerKey> {
    const latest = await this.latestKey(tx, shift);
    return tx.answerKey.create({ data: { shift, version: (latest?.version ?? 0) + 1, answers, dropped, note } });
  }

  // ---------- scores ----------
  /** skipDuplicates = ON CONFLICT DO NOTHING on (sheet, key): re-running a chunk never double-scores. */
  async insertScores(tx: Tx, rows: Prisma.ScoreCreateManyInput[]): Promise<void> {
    if (rows.length) await tx.score.createMany({ data: rows, skipDuplicates: true });
  }

  scoreHistory(sheetId: string) {
    return this.db.score.findMany({ where: { sheetId }, orderBy: { createdAt: 'asc' } });
  }

  keysByIds(ids: string[]) {
    return this.db.answerKey.findMany({ where: { id: { in: ids } }, orderBy: { version: 'asc' } });
  }

  /** Sheets that are SCORED but have no score for the given key (missed by a race): to catch up. */
  sheetsMissingScore(shift: number, keyId: string, limit: number) {
    return this.db.$queryRaw<{ id: string; application_id: string; responses: unknown }[]>`
      SELECT s.id, s.application_id, s.responses FROM sheets s
      WHERE s.shift = ${shift} AND s.status = 'SCORED'
        AND NOT EXISTS (SELECT 1 FROM scores sc WHERE sc.sheet_id = s.id AND sc.key_id = ${keyId})
      ORDER BY s.id LIMIT ${limit}`;
  }

  /**
   * Scores of the given keys in a FIXED order (application id): floating-point sums depend on order,
   * so a rebuild from history must add them up exactly as the original run did.
   */
  scoresForKeys(keyIds: string[]): Promise<RawRow[]> {
    return this.db.score.findMany({
      where: { keyId: { in: keyIds } },
      select: { applicationId: true, sheetId: true, keyId: true, shift: true, rawQuarters: true, wrong: true },
      orderBy: { applicationId: 'asc' },
    });
  }

  async meritRows(runId: string): Promise<{ applicationId: string; normalised: number; rank: number }[]> {
    const rows = await this.db.normalisedScore.findMany({ where: { runId }, select: { applicationId: true, normalised: true, rank: true } });
    return rows.map((r) => ({ applicationId: r.applicationId, normalised: Number(r.normalised), rank: r.rank }));
  }

  /** Puts back a deleted merit list under its original run (same id, version and keys). */
  async restoreMerit(tx: Tx, runId: string, rows: RankedRow[]): Promise<void> {
    for (let i = 0; i < rows.length; i += CHUNK) {
      await tx.normalisedScore.createMany({
        data: rows.slice(i, i + CHUNK).map((r) => ({
          runId, applicationId: r.applicationId, sheetId: r.sheetId, keyId: r.keyId,
          shift: r.shift, raw: r.raw, normalised: r.normalised, wrong: r.wrong, rank: r.rank,
        })),
      });
    }
  }

  // ---------- re-score runs ----------
  async startRescore(keyId: string, shift: number): Promise<RescoreRun> {
    return this.db.rescoreRun.upsert({ where: { keyId }, create: { keyId, shift }, update: {} });
  }

  async advanceRescore(tx: Tx, keyId: string, cursor: string, processed: number): Promise<void> {
    await tx.rescoreRun.update({ where: { keyId }, data: { cursor, done: { increment: processed } } });
  }

  async finishRescore(db: Db, keyId: string, at: Date): Promise<void> {
    await db.rescoreRun.update({ where: { keyId }, data: { finishedAt: at } });
  }

  unfinishedRescores(): Promise<number> {
    return this.db.rescoreRun.count({ where: { finishedAt: null } });
  }

  // ---------- objections ----------
  findObjection(applicationId: string, shift: number, question: number) {
    return this.db.objection.findUnique({ where: { applicationId_shift_question: { applicationId, shift, question } } });
  }

  createObjection(data: { applicationId: string; userId: string; shift: number; question: number; claimedAnswer: string | null; reason: string }) {
    return this.db.objection.create({ data });
  }

  /** AWAITING_PAYMENT -> PAID; null if it already moved (duplicate payment event). */
  async markObjectionPaid(tx: Tx, id: string) {
    const { count } = await tx.objection.updateMany({ where: { id, status: 'AWAITING_PAYMENT' }, data: { status: 'PAID' } });
    return count === 1 ? tx.objection.findUnique({ where: { id } }) : null;
  }

  decision(db: Db, shift: number, question: number) {
    return db.objectionDecision.findUnique({ where: { shift_question: { shift, question } } });
  }

  createDecision(tx: Tx, shift: number, question: number, outcome: string, note: string) {
    return tx.objectionDecision.create({ data: { shift, question, outcome, note } });
  }

  /** Every PAID objection on the question takes the outcome; returns the ids that changed (one statement). */
  async applyOutcome(tx: Tx, shift: number, question: number, outcome: 'UPHELD' | 'REJECTED', at: Date): Promise<string[]> {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      UPDATE objections SET status = ${outcome}::"ObjectionStatus", decided_at = ${at}
      WHERE shift = ${shift} AND question = ${question} AND status = 'PAID'
      RETURNING id`;
    return rows.map((r) => r.id);
  }

  objectionsOfUser(userId: string) {
    return this.db.objection.findMany({ where: { userId }, orderBy: [{ shift: 'asc' }, { question: 'asc' }] });
  }

  async objectionStats(): Promise<Record<string, number>> {
    const groups = await this.db.objection.groupBy({ by: ['status'], _count: { _all: true } });
    return Object.fromEntries(groups.map((g) => [g.status, g._count._all]));
  }

  async addOutboxBatch(tx: Tx, type: string, payloads: object[]): Promise<void> {
    const traceId = currentTraceId();
    for (let i = 0; i < payloads.length; i += CHUNK) {
      await tx.outbox.createMany({ data: payloads.slice(i, i + CHUNK).map((payload) => ({ id: randomUUID(), type, payload, traceId })) });
    }
  }

  // ---------- normalisation ----------
  latestNormalisation(): Promise<NormalisationRun | null> {
    return this.db.normalisationRun.findFirst({ orderBy: { version: 'desc' } });
  }

  async saveNormalisation(tx: Tx, version: number, keyIds: string[], stats: object, rows: RankedRow[]): Promise<NormalisationRun> {
    const run = await tx.normalisationRun.create({ data: { version, keyIds, stats } });
    for (let i = 0; i < rows.length; i += CHUNK) {
      await tx.normalisedScore.createMany({
        data: rows.slice(i, i + CHUNK).map((r) => ({
          runId: run.id, applicationId: r.applicationId, sheetId: r.sheetId, keyId: r.keyId,
          shift: r.shift, raw: r.raw, normalised: r.normalised, wrong: r.wrong, rank: r.rank,
        })),
      });
    }
    return run;
  }

  normalisedFor(runId: string, applicationId: string) {
    return this.db.normalisedScore.findUnique({ where: { runId_applicationId: { runId, applicationId } } });
  }
}
