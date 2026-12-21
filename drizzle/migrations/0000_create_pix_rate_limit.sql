CREATE TABLE public.pix_rate_limits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key_type text NOT NULL CHECK (key_type IN ('ip', 'visitor')),
  key_hash text NOT NULL,
  generated_count integer NOT NULL DEFAULT 0 CHECK (generated_count >= 0),
  last_generated_at timestamptz,
  last_paid_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (key_type, key_hash)
);

CREATE TABLE public.pix_rate_limit_charges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ip_hash text,
  visitor_hash text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('order', 'freight')),
  status text NOT NULL DEFAULT 'reserved' CHECK (status IN ('reserved', 'pending', 'paid', 'failed')),
  transaction_id text UNIQUE,
  paid_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX pix_rate_limit_charges_ip_idx ON public.pix_rate_limit_charges (ip_hash, created_at DESC);
CREATE INDEX pix_rate_limit_charges_visitor_idx ON public.pix_rate_limit_charges (visitor_hash, created_at DESC);

CREATE TABLE public.pix_rate_limit_resets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key_type text NOT NULL CHECK (key_type IN ('ip', 'visitor')),
  key_hash text NOT NULL,
  transaction_id text NOT NULL,
  previous_count integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (key_type, key_hash, transaction_id)
);

GRANT ALL ON public.pix_rate_limits, public.pix_rate_limit_charges, public.pix_rate_limit_resets TO service_role;

ALTER TABLE public.pix_rate_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pix_rate_limit_charges ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pix_rate_limit_resets ENABLE ROW LEVEL SECURITY;

-- Reserves one Pix attempt. Row locks taken in a fixed order make concurrent calls queue,
-- so two simultaneous requests can never both take the last attempt.
CREATE FUNCTION public.pix_rate_limit_reserve(p_ip_hash text, p_visitor_hash text, p_kind text, p_limit integer)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_used integer;
  v_charge_id uuid;
BEGIN
  IF p_ip_hash IS NOT NULL THEN
    INSERT INTO public.pix_rate_limits (key_type, key_hash) VALUES ('ip', p_ip_hash)
    ON CONFLICT (key_type, key_hash) DO NOTHING;
  END IF;
  INSERT INTO public.pix_rate_limits (key_type, key_hash) VALUES ('visitor', p_visitor_hash)
  ON CONFLICT (key_type, key_hash) DO NOTHING;

  SELECT COALESCE(MAX(locked.generated_count), 0) INTO v_used
  FROM (
    SELECT generated_count FROM public.pix_rate_limits
    WHERE (key_type = 'ip' AND key_hash = p_ip_hash) OR (key_type = 'visitor' AND key_hash = p_visitor_hash)
    ORDER BY key_type, key_hash
    FOR UPDATE
  ) AS locked;

  IF v_used >= p_limit THEN
    RETURN jsonb_build_object('allowed', false, 'used', v_used, 'limit', p_limit);
  END IF;

  UPDATE public.pix_rate_limits
  SET generated_count = generated_count + 1, last_generated_at = now(), updated_at = now()
  WHERE (key_type = 'ip' AND key_hash = p_ip_hash) OR (key_type = 'visitor' AND key_hash = p_visitor_hash);

  INSERT INTO public.pix_rate_limit_charges (ip_hash, visitor_hash, kind)
  VALUES (p_ip_hash, p_visitor_hash, p_kind)
  RETURNING id INTO v_charge_id;

  RETURN jsonb_build_object('allowed', true, 'used', v_used + 1, 'limit', p_limit, 'charge_id', v_charge_id);
END;
$$;

-- Gives the attempt back when the provider refused the request before creating a charge.
CREATE FUNCTION public.pix_rate_limit_release(p_charge_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_ip text;
  v_visitor text;
BEGIN
  UPDATE public.pix_rate_limit_charges
  SET status = 'failed', updated_at = now()
  WHERE id = p_charge_id AND status = 'reserved'
  RETURNING ip_hash, visitor_hash INTO v_ip, v_visitor;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  PERFORM 1 FROM public.pix_rate_limits
  WHERE (key_type = 'ip' AND key_hash = v_ip) OR (key_type = 'visitor' AND key_hash = v_visitor)
  ORDER BY key_type, key_hash
  FOR UPDATE;

  UPDATE public.pix_rate_limits
  SET generated_count = GREATEST(generated_count - 1, 0), updated_at = now()
  WHERE (key_type = 'ip' AND key_hash = v_ip) OR (key_type = 'visitor' AND key_hash = v_visitor);
  RETURN true;
END;
$$;

-- Resets the counters once per paid charge; a repeated notification finds the charge
-- already marked paid and changes nothing.
CREATE FUNCTION public.pix_rate_limit_confirm_paid(p_transaction_id text, p_paid_at timestamptz)
RETURNS boolean
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_ip text;
  v_visitor text;
  v_paid_at timestamptz := COALESCE(p_paid_at, now());
BEGIN
  UPDATE public.pix_rate_limit_charges
  SET status = 'paid', paid_at = v_paid_at, updated_at = now()
  WHERE transaction_id = p_transaction_id AND status = 'pending'
  RETURNING ip_hash, visitor_hash INTO v_ip, v_visitor;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  PERFORM 1 FROM public.pix_rate_limits
  WHERE (key_type = 'ip' AND key_hash = v_ip) OR (key_type = 'visitor' AND key_hash = v_visitor)
  ORDER BY key_type, key_hash
  FOR UPDATE;

  INSERT INTO public.pix_rate_limit_resets (key_type, key_hash, transaction_id, previous_count)
  SELECT key_type, key_hash, p_transaction_id, generated_count FROM public.pix_rate_limits
  WHERE (key_type = 'ip' AND key_hash = v_ip) OR (key_type = 'visitor' AND key_hash = v_visitor)
  ON CONFLICT (key_type, key_hash, transaction_id) DO NOTHING;

  UPDATE public.pix_rate_limits
  SET generated_count = 0, last_paid_at = v_paid_at, updated_at = now()
  WHERE (key_type = 'ip' AND key_hash = v_ip) OR (key_type = 'visitor' AND key_hash = v_visitor);
  RETURN true;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.pix_rate_limit_reserve(text, text, text, integer) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.pix_rate_limit_release(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.pix_rate_limit_confirm_paid(text, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pix_rate_limit_reserve(text, text, text, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.pix_rate_limit_release(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.pix_rate_limit_confirm_paid(text, timestamptz) TO service_role;