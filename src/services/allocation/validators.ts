import { z } from 'zod';

export const runRequestSchema = z.object({
  mode: z.enum(['commit', 'verify']).default('commit'),
  allowShortfall: z.boolean().default(false),
}).strict();

export const runIdSchema = z.object({ id: z.uuid() });
export const applicationIdSchema = z.object({ applicationId: z.uuid() });
export const seedSchema = z.object({ scale: z.number().positive().max(1).default(0.02) });
