BEGIN;
-- Serialize membership changes with revocation, including old worker versions
-- that write through PostgREST directly.
CREATE FUNCTION public.require_library_connection() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  PERFORM 1 FROM public.connected_accounts
    WHERE id = NEW.connected_account_id AND user_id = NEW.user_id
      AND provider = 'youtube' AND status = 'active'
    FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Library connection changed' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION public.require_library_connection() FROM PUBLIC;
CREATE TRIGGER require_library_connection
  BEFORE INSERT OR UPDATE OF connected_account_id, user_id, content_source_id, availability, last_seen_at
  ON public.creator_library_memberships FOR EACH ROW EXECUTE FUNCTION public.require_library_connection();
COMMIT;
