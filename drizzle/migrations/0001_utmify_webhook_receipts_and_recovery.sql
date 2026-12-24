ALTER TABLE public.utmify_orders ADD COLUMN last_provider_check_at timestamptz;
CREATE INDEX utmify_orders_provider_check_idx ON public.utmify_orders(last_provider_check_at NULLS FIRST,id);
CREATE TABLE public.pagap_webhook_receipts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),transaction_id text NOT NULL,event text NOT NULL CHECK(event IN ('pending','paid','refunded')),paid_at timestamptz,processed_at timestamptz,last_error text,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),UNIQUE(transaction_id,event));
GRANT ALL ON public.pagap_webhook_receipts TO service_role;
ALTER TABLE public.pagap_webhook_receipts ENABLE ROW LEVEL SECURITY;
CREATE INDEX pagap_webhook_receipts_pending_idx ON public.pagap_webhook_receipts(created_at,id) WHERE processed_at IS NULL;
CREATE OR REPLACE FUNCTION public.utmify_finish_event(p_event_id uuid,p_token uuid,p_success boolean,p_http_status integer DEFAULT NULL,p_error text DEFAULT NULL) RETURNS boolean LANGUAGE plpgsql SET search_path=public AS $$
DECLARE event_row public.utmify_order_events;
BEGIN
SELECT e.* INTO event_row FROM public.utmify_order_events e JOIN public.utmify_orders o ON o.id=e.order_id WHERE e.id=p_event_id AND o.report_token=p_token FOR UPDATE OF o;
IF NOT FOUND THEN RETURN false; END IF;
UPDATE public.utmify_order_events SET reported_at=CASE WHEN p_success THEN now() ELSE reported_at END,last_http_status=p_http_status,last_error=p_error,updated_at=now() WHERE id=p_event_id;
UPDATE public.utmify_orders SET report_token=NULL,report_lease_until=NULL,paid_reported_at=CASE WHEN p_success AND event_row.status='paid' THEN coalesce(paid_reported_at,now()) ELSE paid_reported_at END,updated_at=now() WHERE id=event_row.order_id;
RETURN true;
END $$;
CREATE FUNCTION public.utmify_recovery_orders() RETURNS TABLE(transaction_id text) LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
RETURN QUERY WITH candidates AS (SELECT o.id,coalesce(c.transaction_id,o.transaction_id) AS txn FROM public.utmify_orders o LEFT JOIN public.payment_gateway_charges c ON c.utmify_order_id=o.id WHERE (c.id IS NOT NULL OR o.transaction_id LIKE 'txn_%') AND (o.payment_status NOT IN ('refunded','chargedback') OR EXISTS(SELECT 1 FROM public.utmify_order_events e WHERE e.order_id=o.id AND e.status=o.payment_status AND e.reported_at IS NULL)) ORDER BY o.last_provider_check_at NULLS FIRST,o.id LIMIT 200 FOR UPDATE OF o SKIP LOCKED), touched AS (UPDATE public.utmify_orders o SET last_provider_check_at=now() FROM candidates x WHERE o.id=x.id RETURNING x.txn) SELECT touched.txn FROM touched;
END $$;
REVOKE ALL ON FUNCTION public.utmify_recovery_orders() FROM public,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.utmify_recovery_orders() TO service_role;