-- In one psql session, create the temporary table, COPY human reviews into it,
-- then include this file again with the same run_id. No production schema writes.
CREATE TEMP TABLE IF NOT EXISTS find_quality_review (
  case_id text NOT NULL, arm text NOT NULL, cache_condition text NOT NULL,
  operation_id uuid NOT NULL UNIQUE, cohort_sha256 text NOT NULL CHECK (cohort_sha256 ~ '^[a-f0-9]{64}$'),
  expected_products int NOT NULL CHECK(expected_products>=0), correct_products int NOT NULL CHECK(correct_products BETWEEN 0 AND expected_products),
  expected_places int NOT NULL CHECK(expected_places>=0), correct_places int NOT NULL CHECK(correct_places BETWEEN 0 AND expected_places),
  exact_claims int NOT NULL CHECK(exact_claims>=0), correct_exact int NOT NULL CHECK(correct_exact BETWEEN 0 AND exact_claims),
  note_correct boolean, grounded_cards int NOT NULL CHECK(grounded_cards>=0),
  real_images int NOT NULL CHECK(real_images BETWEEN 0 AND grounded_cards), artwork int NOT NULL CHECK(artwork BETWEEN 0 AND grounded_cards-real_images),
  useful_actions int NOT NULL CHECK(useful_actions BETWEEN 0 AND grounded_cards), comparable_offers int NOT NULL CHECK(comparable_offers>=0),
  useful_items int NOT NULL CHECK(useful_items BETWEEN 0 AND grounded_cards),
  first_card_ms int CHECK(first_card_ms>=0), completion_ms int NOT NULL CHECK(completion_ms>=0),
  PRIMARY KEY(case_id,arm,cache_condition)
);
WITH paired AS (
  SELECT case_id,cache_condition,cohort_sha256
  FROM find_quality_review r JOIN finops_benchmark_members m USING (operation_id,arm)
  WHERE m.run_id=:'run_id' AND arm IN ('current','candidate')
  GROUP BY 1,2,3 HAVING count(*)=2
), scored AS (
  SELECT r.*, c.gross_usd,c.unresolved_attempts,m.closed_at
  FROM paired JOIN find_quality_review r USING(case_id,cache_condition,cohort_sha256)
  JOIN finops_benchmark_members m USING(operation_id,arm)
  JOIN finops_operation_costs c ON c.id=r.operation_id
  WHERE m.run_id=:'run_id' AND arm IN ('current','candidate')
)
SELECT cohort_sha256,cache_condition,arm,count(*) AS paired_cases,
  sum(correct_products)::numeric/nullif(sum(expected_products),0) AS product_recall,
  sum(correct_places)::numeric/nullif(sum(expected_places),0) AS place_recall,
  sum(correct_exact)::numeric/nullif(sum(exact_claims),0) AS exact_precision,
  avg(note_correct::int) AS note_accuracy,count(note_correct) AS reviewed_notes,
  sum(real_images)::numeric/nullif(sum(grounded_cards),0) AS real_image_coverage,
  sum(artwork) AS artwork_cards,sum(grounded_cards-real_images-artwork) AS blank_cards,
  sum(useful_actions)::numeric/nullif(sum(grounded_cards),0) AS action_coverage,
  sum(comparable_offers) AS comparable_offers,sum(useful_items) AS confirmed_useful_items,
  percentile_cont(array[0.5,0.95]) WITHIN GROUP(ORDER BY first_card_ms) AS first_card_median_p95_ms,
  count(first_card_ms) AS finds_with_first_card,
  percentile_cont(array[0.5,0.95]) WITHIN GROUP(ORDER BY completion_ms) AS completion_median_p95_ms,
  count(*) FILTER(WHERE closed_at IS NULL OR unresolved_attempts<>0) AS incomplete_costs,
  CASE WHEN bool_and(closed_at IS NOT NULL AND unresolved_attempts=0) THEN avg(gross_usd) END AS extraction_usd_per_find,
  CASE WHEN bool_and(closed_at IS NOT NULL AND unresolved_attempts=0) THEN sum(gross_usd)/nullif(sum(useful_items),0) END AS extraction_usd_per_useful_item
FROM scored GROUP BY 1,2,3 ORDER BY 1,2,3;
