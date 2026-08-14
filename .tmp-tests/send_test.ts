import { handleSendTransactionalEmail } from '../src/lib/send-transactional-email.server';
const r = await handleSendTransactionalEmail({
  templateName: 'notification-test',
  recipientEmail: 'inkd@kdx.8shield.net',
  idempotencyKey: 'closeout-app-test-2026-08-14-b',
  templateData: { title: 'Email delivery closeout test', body: 'App notification path test fired from the portal.', event_type: 'notification_test', recipient_name: 'Inkd Admin' },
});
console.log(JSON.stringify(r));
