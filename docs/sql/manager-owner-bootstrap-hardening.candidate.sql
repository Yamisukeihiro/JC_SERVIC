-- JC Services V3.1: preserve legacy bootstrap, restrict personal mode to configured owner.
CREATE OR REPLACE FUNCTION public.bootstrap_first_owner()
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  current_uid UUID := auth.uid();
  current_email TEXT := COALESCE(auth.jwt() ->> 'email', '');
BEGIN
  IF current_uid IS NULL OR current_email = '' THEN
    RETURN FALSE;
  END IF;

  -- In personal mode, only the explicitly configured owner can use legacy bootstrap.
  IF EXISTS (SELECT 1 FROM jc_private.manager_access a WHERE a.singleton AND a.mode = 'owner_only' AND a.owner_id IS DISTINCT FROM current_uid) THEN
    RETURN FALSE;
  END IF;

  -- Si déjà autorisé, retourne vrai immédiatement
  IF EXISTS (
    SELECT 1 FROM public.authorized_users
    WHERE user_id = current_uid AND active = TRUE
  ) THEN
    RETURN TRUE;
  END IF;

  -- Verrou transactionnel empêchant toute course à la création du premier compte
  LOCK TABLE public.authorized_users IN EXCLUSIVE MODE;

  IF NOT EXISTS (SELECT 1 FROM public.authorized_users) THEN
    INSERT INTO public.authorized_users (user_id, email, role, active)
    VALUES (current_uid, lower(current_email), 'owner', TRUE);
    RETURN TRUE;
  END IF;

  RETURN FALSE;
END;
$function$;
