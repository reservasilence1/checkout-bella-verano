import { createFileRoute } from '@tanstack/react-router';
import { handlePagapWebhook } from '@/lib/pagap-webhook.server';
export const Route = createFileRoute('/api/public/pagap-webhook')({ server: { handlers: { POST: ({ request }) => handlePagapWebhook(request) } } });
