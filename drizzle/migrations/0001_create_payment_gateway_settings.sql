CREATE TABLE public.payment_gateway_settings (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 checkout_key text NOT NULL UNIQUE CHECK (checkout_key IN ('order','freight')),
 gateway text NOT NULL DEFAULT 'pagap' CHECK (gateway IN ('pagap','duttyfy')),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, UPDATE ON public.payment_gateway_settings TO service_role;
REVOKE ALL ON public.payment_gateway_settings FROM anon, authenticated;
ALTER TABLE public.payment_gateway_settings ENABLE ROW LEVEL SECURITY;
INSERT INTO public.payment_gateway_settings (checkout_key, gateway) VALUES ('order','pagap'), ('freight','pagap');