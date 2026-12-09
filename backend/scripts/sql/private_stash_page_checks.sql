-- Disposable owner-only fixture; all source IDs and catalog names are synthetic.
ALTER TABLE catalog_products ADD COLUMN category text;
ALTER TABLE content_source_products ADD COLUMN evidence jsonb DEFAULT '{}',ADD COLUMN IF NOT EXISTS catalog_product_id uuid,ADD COLUMN IF NOT EXISTS discovered_product_id uuid;
CREATE TABLE private_product_findings(user_id uuid,source_product_id uuid,import_id uuid,snapshot jsonb,saved_at timestamptz,removed_at timestamptz,
 PRIMARY KEY(user_id,source_product_id));
CREATE FUNCTION find_action_summaries(uuid) RETURNS jsonb LANGUAGE sql AS $$SELECT '[]'::jsonb$$;
