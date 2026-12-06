import { Router } from 'express';
import { z } from 'zod';
import { notFound, unavailable } from '../../shared/http/errors';
import type { PaymentGatewaySim } from './gateway';

const createOrderSchema = z.object({
  merchantOrderId: z.string().min(1),
  referenceId: z.string().min(1),
  amountPaise: z.number().int().positive(),
  callbackUrl: z.url(),
});
const paySchema = z.object({ outcome: z.enum(['success', 'failure']).default('success') });
const refundSchema = z.object({ paymentId: z.string().min(1), amountPaise: z.number().int().positive(), idempotencyKey: z.string().min(1) });

export function gatewayRoutes(sim: PaymentGatewaySim): Router {
  const r = Router();

  // Fault switch "down": the provider API is unreachable.
  r.use('/v1', (_req, _res, next) => next(sim.faults.down ? unavailable('gateway down (simulated)') : undefined));

  r.post('/v1/orders', (req, res) => {
    const o = sim.createOrder(createOrderSchema.parse(req.body));
    res.status(201).json({ id: o.id, status: o.status });
  });

  r.get('/v1/orders/:id', (req, res) => {
    const o = sim.getOrder(req.params.id);
    if (!o) throw notFound('order');
    res.json({ id: o.id, status: o.status, paymentId: o.paymentId ?? null, amountPaise: o.amountPaise });
  });

  // The candidate "completes checkout" (called by the scenario runner acting as the candidate).
  r.post('/checkout/:id/pay', async (req, res) => {
    const { outcome } = paySchema.parse(req.body ?? {});
    const o = sim.pay(req.params.id, outcome);
    if (!o) throw notFound('order');
    if (sim.faults.payTimeout) {
      await new Promise((resolve) => setTimeout(resolve, 2000));
      res.status(504).json({ error: 'gateway timeout (simulated); the money may still have been taken' });
      return;
    }
    res.json({ id: o.id, status: o.status });
  });

  r.post('/v1/refunds', (req, res) => {
    res.status(201).json(sim.refund(refundSchema.parse(req.body)));
  });

  // ---- test controls ----
  r.get('/v1/ledger/:referenceId', (req, res) => {
    res.json(sim.ledger(req.params.referenceId));
  });
  r.get('/__faults', (_req, res) => {
    res.json(sim.faults);
  });
  r.post('/__faults', (req, res) => {
    sim.faults = { ...sim.faults, ...req.body };
    res.json(sim.faults);
  });
  r.post('/__reset', (_req, res) => {
    sim.reset();
    res.json({ ok: true });
  });

  return r;
}
