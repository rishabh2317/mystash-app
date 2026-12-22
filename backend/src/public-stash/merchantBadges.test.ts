import assert from 'node:assert/strict';
import test from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { MERCHANT_EVIDENCE_VERSION } from '../product-intelligence/verification/merchantEvidence';
import { withMerchantBadges } from './merchantBadges';

test('public badges batch authorized rows by namespace and expose only eligible hostnames', async () => {
  const reads: string[][] = [];
  const db = {
    from(table: string) {
      return {
        select: () => ({
          in: async (_: string, ids: string[]) => {
            reads.push([table, ...ids]);
            return {
              data: ids.map((id) => ({
                id,
                name: 'Headphones',
                status: id === 'hidden' ? 'HIDDEN' : 'ACTIVE',
                internal_status: 'ACTIVE',
                merchant_url:
                  id === 'foreign'
                    ? null
                    : 'https://www.amazon.in/dp/B0DGHYQCTQ?tag=secret',
                metadata:
                  id === 'foreign'
                    ? {
                        shopping_candidates: [
                          {
                            url: 'https://www.amazon.com/dp/B0DGHYQCTQ',
                            countryAvailability: { excludedCountries: ['IN'] },
                          },
                        ],
                      }
                    : id === 'unverified'
                      ? { merchant_evidence_version: MERCHANT_EVIDENCE_VERSION }
                      : {},
              })),
            };
          },
        }),
      };
    },
  } as unknown as SupabaseClient;
  const results = await withMerchantBadges(
    db,
    [
      ...['a', 'hidden', 'foreign', 'unverified'].map((id) => ({
        id,
        title: id,
        namespace: 'catalog' as const,
      })),
      { id: 'b', title: 'b', namespace: 'discovered' },
    ],
    'IN',
  );
  assert.deepEqual(reads, [
    ['catalog_products', 'a', 'hidden', 'foreign', 'unverified'],
    ['discovered_products', 'b'],
  ]);
  assert.deepEqual(
    results.map((r) => r.merchantProviders),
    [['www.amazon.in'], [], [], [], ['www.amazon.in']],
  );
  assert.doesNotMatch(JSON.stringify(results), /secret|B0DGHYQCTQ/);
});
