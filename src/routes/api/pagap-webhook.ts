import { createFileRoute } from '@tanstack/react-router';
import { handlePagapWebhook } from '@/lib/pagap-webhook.server';
/** Preserve the previous URL while using the documented Pagap signature contract. */
export const Route = createFileRoute('/api/pagap-webhook')({ server: { handlers: { POST: ({ request }) => handlePagapWebhook(request) } } });
