import { Router } from 'express';
import { allowRoles, requireInternal } from '../../shared/http/internalAuth';
import type { NotificationController } from './controller';

export function notificationRoutes(c: NotificationController): Router {
  const r = Router();
  r.use(requireInternal);

  // PUBLIC at the gateway: vendors' delivery receipts, trusted by their signature.
  r.post('/webhooks/:channel', c.receipt);

  r.post('/notifications/campaigns', allowRoles('admin'), c.createCampaign);
  r.get('/notifications/campaigns/:topic', allowRoles('admin', 'service'), c.stats);
  return r;
}
