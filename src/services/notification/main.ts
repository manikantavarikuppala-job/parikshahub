// Notification service API: campaigns, delivery receipts, and the contacts it keeps from events.
import { config } from '../../shared/config';
import { createApp, finishApp, listen } from '../../shared/http/app';
import { runOnce } from '../../shared/messaging/inbox';
import { RabbitBus } from '../../shared/messaging/rabbit';
import { NotificationController } from './controller';
import { notificationRoutes } from './routes';
import { buildNotification } from './setup';

async function main() {
  const { prisma, redis, clock, service } = buildNotification();
  const bus = new RabbitBus();
  await bus.connect();

  // Phone numbers of confirmed candidates (only this service keeps them besides the application service).
  await bus.consume({ queue: 'notification.contacts', bindings: ['application.confirmed.v1'], prefetch: 50 }, (msg) =>
    runOnce(prisma, 'notification.contacts', msg.messageId, (tx) => service.onCandidateConfirmed(tx, msg.payload)).then(() => undefined));

  const app = createApp({ clock, rawBodyPrefix: '/webhooks' });
  app.use(notificationRoutes(new NotificationController(service)));
  finishApp(app);
  listen(app, config.port, async () => {
    await bus.close();
    redis.disconnect();
    await prisma.$disconnect();
  });
}

void main();
