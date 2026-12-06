import type { Clock } from '../../../shared/clock';
import { badRequest, conflict, forbidden, notFound } from '../../../shared/http/errors';
import { logger } from '../../../shared/logger';
import type { MeritSource } from '../adapters/MeritSource';
import type { Publication, ResultStore } from './ResultStore';

const PAGE = 5000;

export class ResultsService {
  private publications: Publication[] = []; // tiny list, refreshed every few seconds

  constructor(private readonly store: ResultStore, private readonly source: MeritSource, private readonly clock: Clock) {}

  async refresh(): Promise<void> {
    this.publications = await this.store.publications();
  }

  /**
   * scoring.normalised.v1 -> copy that normalisation version into the read model BEFORE anyone may see
   * it. Re-running after a crash just rewrites the same fields; "prepared" is set only at the end.
   */
  async prepare(version: number): Promise<void> {
    if (await this.store.isPrepared(version)) return;
    let afterRank = 0;
    let count = 0;
    for (;;) {
      const rows = await this.source.page(version, afterRank, PAGE);
      if (rows.length === 0) break;
      await this.store.putPage(version, rows);
      afterRank = rows[rows.length - 1].rank;
      count += rows.length;
    }
    await this.store.markPrepared(version, count, this.clock.now());
    logger.info('results revision prepared', { revision: version, count });
  }

  /**
   * Schedules a prepared revision to go live at publishAt (embargo until then). A revision after the
   * first is a correction and must say why; going back to an older revision is not allowed.
   */
  async publish(revision: number, publishAt: Date, reason: string | undefined): Promise<Publication> {
    if (!(await this.store.isPrepared(revision))) throw conflict(`Revision ${revision} is not prepared yet`);
    await this.refresh();
    const latest = this.publications[this.publications.length - 1];
    if (latest && revision <= latest.revision) throw conflict(`Revision ${latest.revision} is already published or scheduled`);
    if (latest && !reason) throw badRequest('A correction must give a reason');
    const p: Publication = { revision, publishAt: publishAt.toISOString(), reason: reason ?? 'First publication' };
    await this.store.addPublication(p);
    await this.refresh();
    logger.info('results publication scheduled', { ...p });
    return p;
  }

  /** Revisions already live at this moment (decided per request with the clock: exact to the second). */
  private live(): Publication[] {
    const now = this.clock.now().getTime();
    return this.publications.filter((p) => new Date(p.publishAt).getTime() <= now);
  }

  /** Public lookup by application id + date of birth; a mismatch looks exactly like "not found". */
  async lookup(applicationId: string, dob: string) {
    const result = await this.resultFor(applicationId);
    if (result.dob !== dob) throw notFound('No result for these details');
    return result.view;
  }

  async mine(userId: string) {
    const applicationId = await this.store.applicationOf(userId);
    if (!applicationId) throw notFound('No result');
    return (await this.resultFor(applicationId)).view;
  }

  /** Current result plus every earlier published revision with its reason: no silent changes. */
  private async resultFor(applicationId: string) {
    const live = this.live();
    if (live.length === 0) throw forbidden('Results are not published yet');
    const records = await this.store.records(applicationId, live.map((p) => p.revision));
    const current = records[records.length - 1];
    if (!current) throw notFound('No result for these details');
    return {
      dob: current.dob,
      view: {
        applicationId,
        revision: live[live.length - 1].revision,
        rank: current.rank,
        normalised: current.normalised,
        raw: current.raw,
        shift: current.shift,
        history: live.map((p, i) => ({
          revision: p.revision, publishedAt: p.publishAt, reason: p.reason,
          rank: records[i]?.rank ?? null, normalised: records[i]?.normalised ?? null,
        })),
      },
    };
  }

  async status() {
    await this.refresh();
    const live = this.live();
    return { prepared: await this.store.prepared(), publications: this.publications, liveRevision: live[live.length - 1]?.revision ?? null };
  }

  sample(revision: number, n: number) {
    return this.store.sample(revision, n);
  }
}
