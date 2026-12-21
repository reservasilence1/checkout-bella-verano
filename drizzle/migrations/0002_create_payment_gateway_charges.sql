CREATE TABLE public.payment_gateway_charges (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 transaction_id text NOT NULL UNIQUE,
 gateway text NOT NULL CHECK (gateway IN ('pagap','duttyfy')),
 checkout_key text NOT NULL CHECK (checkout_key IN ('order','freight')),
 amount_cents integer NOT NULL CHECK (amount_cents >= 100),
 status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','paid','expired','refunded')),
 expires_at timestamptz NOT NULL,
 paid_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE ON public.payment_gateway_charges TO service_role;
REVOKE ALL ON public.payment_gateway_charges FROM anon, authenticated;
ALTER TABLE public.payment_gateway_charges ENABLE ROW LEVEL SECURITY;