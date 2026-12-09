BEGIN;
-- Additive probe: the previous API can still read its own version function.
CREATE FUNCTION public.first_public_release_ready() RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT NOT EXISTS (
   SELECT FROM unnest(ARRAY[
     'public.stash_product_window(uuid,timestamptz,uuid,text,integer,jsonb)',
     'public.stash_product_facets(uuid)', 'public.stash_finding_page_read(uuid,uuid[])',
     'public.stash_cart_for_products(uuid,uuid[])', 'public.stash_catalog_membership_ids(uuid,uuid[])',
     'public.stash_owner_header(uuid)', 'public.stash_place_window(uuid,timestamptz,uuid,integer)',
     'public.stash_place_revision(uuid)'
   ]) AS required(signature)
   WHERE NOT coalesce(has_function_privilege('service_role',to_regprocedure(signature),'execute'),false)
 ) AND to_regprocedure('public.find_membership_facts(uuid,uuid[])') IS NOT NULL
   AND EXISTS (SELECT FROM pg_index WHERE indexrelid=to_regclass('public.collections_editable_library_source_idx')
               AND indisvalid AND indisunique)
   AND EXISTS (SELECT FROM pg_trigger WHERE tgrelid=to_regclass('public.collection_product_tags')
               AND tgname='check_collection_campaign_attachment' AND tgenabled IN ('O','A'))
$$;
REVOKE ALL ON FUNCTION public.first_public_release_ready() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.first_public_release_ready() TO service_role;
COMMIT;
