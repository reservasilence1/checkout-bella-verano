CREATE TABLE public.utmify_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_id TEXT NOT NULL UNIQUE,
  order_payload JSONB NOT NULL,
  paid_reported_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT ALL ON public.utmify_orders TO service_role;
ALTER TABLE public.utmify_orders ENABLE ROW LEVEL SECURITY;