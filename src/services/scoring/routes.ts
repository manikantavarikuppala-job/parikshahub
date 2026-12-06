import express, { Router } from 'express';
import { allowRoles, requireInternal } from '../../shared/http/internalAuth';
import type { ObjectionController, ScanningController, ScoringController } from './controllers';

export function scoringRoutes(scan: ScanningController, score: ScoringController, objections: ObjectionController, testControls: boolean): Router {
  const r = Router();
  r.use(requireInternal);

  const hub = allowRoles('hub', 'admin');
  r.post('/scanning/batches', hub, scan.createBatch);
  r.get('/scanning/batches/:batchId', hub, scan.batchStatus); // what arrived already: resume from here
  r.put('/scanning/batches/:batchId/sheets/:sheetId', hub, express.raw({ type: '*/*', limit: '256kb' }), scan.upload);

  const admin = allowRoles('admin');
  r.post('/keys', admin, score.publishKey);
  r.get('/scores/review', admin, score.reviewQueue);
  r.post('/scores/review/:sheetId', admin, score.resolveReview);
  r.post('/scores/normalise', admin, score.normalise);
  r.get('/scores/status', allowRoles('admin', 'service'), score.status);
  r.get('/scores/me', allowRoles('candidate'), score.myScores); // only after the publication minute
  r.get('/scores/candidates/:applicationId', allowRoles('admin', 'service'), score.explanation);
  r.post('/scores/merit/:version/rebuild', admin, score.rebuildMerit);

  r.post('/objections', allowRoles('candidate'), objections.file);
  r.get('/objections/me', allowRoles('candidate'), objections.mine);
  r.post('/objections/decisions', admin, objections.decide);
  r.get('/objections/stats', admin, objections.stats);

  // INTERNAL: the results service copies a normalisation version, page by page, into its read model.
  r.get('/internal/merit/:version', allowRoles('service'), score.meritPage);

  // Test-only: lets the scanning hub simulator know which candidates sat which shift.
  if (testControls) r.get('/__test/roster', allowRoles('service'), score.roster);
  return r;
}
