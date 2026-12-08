# PLAN (8)/(9) remaining implementation scope

Reliable product identity refinement is the remaining engineering work. A Find can finish with the evidence it has. Camera and Gallery continue to start a new Find. Attaching screenshots or clips to an existing Find is deferred entirely and requires user feedback before reconsideration.

## Identity decision

Continuity and exact identification are two separate decisions. First establish that two observations describe the same object in the same authorized source. Then apply the existing product and variant verification rules to the stronger evidence. Continuity can improve a description even when the exact model, size or pack remains unknown.

- Accept a one-to-one association supported by a common source-linked object instance or by a verified identifier of the appropriate scope with compatible variant evidence. A merchant-local SKU requires the same merchant namespace. An identifier shared by several visible instances cannot select one of them.
- The current media analyzer assigns object IDs from frame and detection order. These IDs apply to one analysis result. Across retries or reanalysis, require corroboration from the same immutable frame and an unambiguous corresponding object region, or independent identifying evidence. A name, array position, frame timestamp, shared frame, brand, category, similar photo or merchant search result alone cannot establish continuity.
- Check conflicts in model, identifiers and observed variant attributes before matching. Evaluate candidates in both directions across the batch. Multiple plausible pairings, indistinguishable objects, contradictory evidence and unsupported renames retain separate findings. Replaying the same evidence must reproduce the same findings.
- Apply the same decision during progressive extraction, scoped retries and the existing bounded recovery path. A retained copy of an early hypothesis in the final batch is prior evidence for that object. It must not create a second card or disqualify an otherwise unique refinement.

## Persistence and merchant revalidation

- Update the existing content-source product row under its current worker lease. Preserve its ID, external key, source attribution, owner-authorized image references and useful prior observations. Weaker or empty later evidence cannot downgrade an exact identity or erase its image. An independently verified, permitted exact image may replace the displayed preview.
- Carry the owner's existing private finding and Stash state through catalog or discovered-product resolution. An active save stays visible once, a removed save stays removed, and an unsaved alternative remains unsaved. Check both the private finding and canonical membership projections, including concurrent removal during refinement.
- In the identity update transaction, revoke offers and invalidate pending merchant work for the previous identity or variant. Fence late writes against the identity evidence they verified, including the initial merchant lookup and a leased retry. Reuse existing country-aware verification and affiliate handling to restore eligible actions. The card and its grounded search action remain usable during verification.
- Keep private captures and derived observations owner-scoped. Use the current operation ID, child-work ownership, provider-attempt accounting, cancellation checks and retry ceilings. Replaying an already applied refinement should generate no new paid work. Use the existing observation, finding, media and membership models.

## Release checks

1. A generic backpack and later object-local evidence identifying its exact variant produce one stable card. Its source, image fallback and prior Stash membership survive the update.
2. Two similar backpacks in one frame, conflicting pack sizes, and reordered object detections across retries cannot cross-bind. Replaying each ambiguous case yields the same distinct cards.
3. Reordered extraction results, duplicate delivery, empty retries and worker crashes preserve identity. A concurrent explicit removal wins over automatic delivery for the refined product.
4. An offer for the old variant becomes unusable at the identity change. A late old merchant response cannot restore it. A freshly verified offer can appear on the same card within the existing budget.
5. Two owners sharing a public source retain independent saves and removals. Private media stays private. FinOps attributes each dispatched attempt once and records reuse on replay.
6. Exercise the worker, PostgreSQL RPCs, Find detail and private Stash projections together with local fixtures. The previously approved live benchmark remains separately gated.
