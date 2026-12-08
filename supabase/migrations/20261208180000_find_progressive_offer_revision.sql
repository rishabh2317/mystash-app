-- Row IDs survive progressive updates. Revoke actions tied to superseded identity evidence.
CREATE FUNCTION public.find_revoke_superseded_offers() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  DELETE FROM find_offer_decisions WHERE product_id=NEW.id;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.find_revoke_superseded_offers() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER find_revoke_superseded_offers AFTER UPDATE OF name,brand,model,category,evidence
ON public.content_source_products FOR EACH ROW WHEN (
  ROW(OLD.name,OLD.brand,OLD.model,OLD.category,OLD.evidence->'observation')
    IS DISTINCT FROM ROW(NEW.name,NEW.brand,NEW.model,NEW.category,NEW.evidence->'observation')
) EXECUTE FUNCTION public.find_revoke_superseded_offers();
