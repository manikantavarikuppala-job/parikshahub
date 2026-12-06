// Composition root of the scoring service (HTTP API for hubs and admins, event consumers, outbox relay).
// Reading, scoring and normalising happen in worker.ts.
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../generated/scoring/client';
import { SystemClock } from '../../shared/clock';
import { config, databaseUrl } from '../../shared/config';
import { createApp, finishApp, listen } from '../../shared/http/app';
import { OutboxRelay } from '../../shared/messaging/outbox';
import { RabbitBus } from '../../shared/messaging/rabbit';
import { S3Storage } from '../../shared/storage/s3';
import { startConsumers } from './consumers';
import { ScanningController, ScoringController } from './controllers';
import { ScanningService } from './domain/ScanningService';
import { ScoringService } from './domain/ScoringService';
import { ScoringRepository } from './repositories';
import { scoringRoutes } from './routes';

async function main() {
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl('scoring') }) });
  const bus = new RabbitBus();
  const storage = new S3Storage();
  await Promise.all([bus.connect(), storage.init()]);
  const clock = new SystemClock();
  const repo = new ScoringRepository(prisma);
  const scoring = new ScoringService(repo, storage, clock, new Date(process.env.RESULTS_PUBLISH_AT ?? '2027-12-31T10:00:00+05:30'));

  const relay = new OutboxRelay(prisma, bus);
  relay.start();
  await startConsumers(bus, prisma, scoring);

  const app = createApp({ clock, jsonLimit: '1mb' }); // answer keys are a few KB of JSON
  app.use(scoringRoutes(new ScanningController(new ScanningService(repo, storage)), new ScoringController(scoring), config.testControls));
  finishApp(app);
  listen(app, config.port, async () => {
    relay.stop();
    await bus.close();
    await prisma.$disconnect();
  });
}

void main();
