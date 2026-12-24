ALTER TABLE public.utmify_orders ADD COLUMN payment_status text NOT NULL DEFAULT 'waiting_payment' CHECK (payment_status IN ('waiting_payment','paid','refused','refunded','chargedback')), ADD COLUMN approved_at timestamptz, ADD COLUMN refunded_at timestamptz, ADD COLUMN report_token uuid, ADD COLUMN report_lease_until timestamptz;
ALTER TABLE public.payment_gateway_charges ADD COLUMN utmify_order_id uuid REFERENCES public.utmify_orders(id);
CREATE INDEX payment_gateway_charges_utmify_order_idx ON public.payment_gateway_charges(utmify_order_id);
UPDATE public.utmify_orders SET payment_status='paid' WHERE paid_reported_at IS NOT NULL;
CREATE TABLE public.utmify_order_events (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid NOT NULL REFERENCES public.utmify_orders(id) ON DELETE CASCADE, status text NOT NULL CHECK (status IN ('waiting_payment','paid','refused','refunded','chargedback')), payload jsonb NOT NULL, attempts integer NOT NULL DEFAULT 0, reported_at timestamptz, last_http_status integer, last_error text, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE(order_id,status));
GRANT ALL ON public.utmify_order_events TO service_role;
ALTER TABLE public.utmify_order_events ENABLE ROW LEVEL SECURITY;
CREATE INDEX utmify_order_events_pending_idx ON public.utmify_order_events(created_at,id) WHERE reported_at IS NULL;
CREATE INDEX utmify_orders_payment_status_idx ON public.utmify_orders(payment_status,created_at,id);
CREATE OR REPLACE FUNCTION public.utmify_queue_event(p_order_id uuid,p_status text,p_payload jsonb,p_approved_at timestamptz DEFAULT NULL,p_refunded_at timestamptz DEFAULT NULL) RETURNS boolean LANGUAGE plpgsql SET search_path=public AS $$
DECLARE current_order public.utmify_orders;
BEGIN
SELECT * INTO current_order FROM public.utmify_orders WHERE id=p_order_id FOR UPDATE;
IF NOT FOUND THEN RETURN false; END IF;
IF p_status NOT IN ('waiting_payment','paid','refused','refunded','chargedback') THEN RAISE EXCEPTION 'Invalid status'; END IF;
IF current_order.payment_status IN ('refunded','chargedback') AND p_status NOT IN ('refunded','chargedback') THEN RETURN true; END IF;
IF current_order.payment_status='paid' AND p_status IN ('waiting_payment','refused') THEN RETURN true; END IF;
IF current_order.payment_status='refused' AND p_status='waiting_payment' THEN RETURN true; END IF;
UPDATE public.utmify_orders SET payment_status=p_status,approved_at=coalesce(approved_at,p_approved_at),refunded_at=coalesce(refunded_at,p_refunded_at),updated_at=now() WHERE id=p_order_id;
IF p_status='paid' AND current_order.paid_reported_at IS NOT NULL THEN RETURN true; END IF;
INSERT INTO public.utmify_order_events(order_id,status,payload) VALUES(p_order_id,p_status,p_payload) ON CONFLICT(order_id,status) DO NOTHING;
RETURN true;
END $$;
CREATE OR REPLACE FUNCTION public.utmify_claim_event(p_order_id uuid,p_token uuid) RETURNS SETOF public.utmify_order_events LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
UPDATE public.utmify_orders o SET report_token=p_token,report_lease_until=now()+interval '2 minutes' WHERE o.id=p_order_id AND (o.report_lease_until IS NULL OR o.report_lease_until<now()) AND EXISTS(SELECT 1 FROM public.utmify_order_events e WHERE e.order_id=o.id AND e.status=o.payment_status AND e.reported_at IS NULL);
IF NOT FOUND THEN RETURN; END IF;
RETURN QUERY UPDATE public.utmify_order_events e SET attempts=attempts+1,updated_at=now() WHERE e.order_id=p_order_id AND e.status=(SELECT payment_status FROM public.utmify_orders WHERE id=p_order_id) AND e.reported_at IS NULL RETURNING e.*;
END $$;
CREATE OR REPLACE FUNCTION public.utmify_finish_event(p_event_id uuid,p_token uuid,p_success boolean,p_http_status integer,p_error text) RETURNS boolean LANGUAGE plpgsql SET search_path=public AS $$
DECLARE event_row public.utmify_order_events;
BEGIN
SELECT e.* INTO event_row FROM public.utmify_order_events e JOIN public.utmify_orders o ON o.id=e.order_id WHERE e.id=p_event_id AND o.report_token=p_token FOR UPDATE OF o;
IF NOT FOUND THEN RETURN false; END IF;
UPDATE public.utmify_order_events SET reported_at=CASE WHEN p_success THEN now() ELSE reported_at END,last_http_status=p_http_status,last_error=p_error,updated_at=now() WHERE id=p_event_id;
UPDATE public.utmify_orders SET report_token=NULL,report_lease_until=NULL,paid_reported_at=CASE WHEN p_success AND event_row.status='paid' THEN coalesce(paid_reported_at,now()) ELSE paid_reported_at END,updated_at=now() WHERE id=event_row.order_id;
RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.utmify_queue_event(uuid,text,jsonb,timestamptz,timestamptz),public.utmify_claim_event(uuid,uuid),public.utmify_finish_event(uuid,uuid,boolean,integer,text) FROM public,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.utmify_queue_event(uuid,text,jsonb,timestamptz,timestamptz),public.utmify_claim_event(uuid,uuid),public.utmify_finish_event(uuid,uuid,boolean,integer,text) TO service_role;