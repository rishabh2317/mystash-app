-- One implicit editable target per creator and library source. Explicit targets
-- and subsequent drafts after publication retain their existing lifecycle.
ALTER TABLE public.collections ADD COLUMN library_source_id uuid
  REFERENCES public.content_sources(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX collections_editable_library_source_idx
  ON public.collections(creator_id, library_source_id)
  WHERE library_source_id IS NOT NULL AND deleted_at IS NULL
    AND status IN ('draft','processing','ready_for_review','review_required');

CREATE FUNCTION public.check_collection_campaign_attachment() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE current_offer public.campaign_products;
BEGIN
  IF NEW.selection_source NOT IN ('CAMPAIGN','BRAND_FEED') AND NEW.campaign_product_id IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT p.* INTO current_offer FROM public.campaign_products p
  JOIN public.campaigns c ON c.id = p.campaign_id
  JOIN public.collections target ON target.id = NEW.collection_id
  JOIN public.users u ON u.id = target.creator_id
  WHERE p.id = NEW.campaign_product_id AND p.catalog_product_id = NEW.catalog_product_id
    AND p.provenance = NEW.selection_source AND u.creator_status = 'ACTIVE'
    AND c.status = 'active' AND (c.starts_at IS NULL OR c.starts_at <= statement_timestamp())
    AND (c.ends_at IS NULL OR c.ends_at > statement_timestamp())
    AND (c.eligibility = 'all_active_creators' OR EXISTS (
      SELECT FROM public.campaign_creator_eligibility e WHERE e.campaign_id = c.id AND e.user_id = u.id));
  IF NOT FOUND THEN RAISE EXCEPTION 'Campaign offer unavailable'; END IF;
  NEW.merchant_url := current_offer.buy_url;
  RETURN NEW;
END;
$$;
CREATE TRIGGER check_collection_campaign_attachment BEFORE INSERT OR
  UPDATE OF campaign_product_id, catalog_product_id, selection_source, collection_id ON public.collection_product_tags
  FOR EACH ROW EXECUTE FUNCTION public.check_collection_campaign_attachment();
