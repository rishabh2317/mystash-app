// Run only on an empty, disposable local Postgres cluster. All fixture DDL rolls back.
const { Client } = require('pg');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { performance } = require('node:perf_hooks');
const host = process.argv[2];
assert(host?.startsWith('/private/tmp/') || host?.startsWith('/tmp/'));
const db = new Client({ host, database: 'postgres' });
const id = (n) => '00000000-0000-0000-0000-' + String(n).padStart(12, '0');
const bytes = (x) => Buffer.byteLength(JSON.stringify(x));
async function main() {
  await db.connect();
  try {
    await db.query(`begin;
      create role anon; create role authenticated; create role service_role;
      create table public.user_public_profiles(id uuid primary key,username text,display_name text,profile_photo_url text,followers_count int);
      create table public.collections(id uuid primary key,creator_id uuid,slug text,title text,hero_thumbnail_url text,published_at timestamptz,views_count int,saves_count int,status text,visibility text,moderation_state text,deleted_at timestamptz);
      create table public.videos(id uuid,collection_id uuid,created_at timestamptz);
      create table public.collection_product_tags(collection_id uuid, catalog_product_id uuid, image_snapshot text, deleted_at timestamptz, include_in_publish boolean,visibility text);
      create table public.collection_media(collection_id uuid,is_primary boolean,thumbnail_url text);
      create table public.engagement_relationship_edges(user_id uuid,object_type text,object_id text,edge_type text,state text);
      create function public.hidden_creator_ids(uuid) returns uuid[] language sql stable as $$select array['${id(2)}'::uuid]$$;
      create index on public.collections(creator_id,published_at desc,id desc);
      create index on public.collection_product_tags(collection_id);
      insert into public.user_public_profiles select lpad(i::text,32,'0')::uuid,'creator'||i,'Name '||i,'https://example.org/avatar/'||i,10 from generate_series(1,1000)i;
      insert into public.collections select lpad(i::text,32,'0')::uuid,lpad(((i-1)%1000+1)::text,32,'0')::uuid,'slug'||i,'Title '||i,'https://example.org/hero/'||i,now()-i*interval '1 second',1,2,'published','public','clear',null from generate_series(1,10000)i;
      insert into public.videos select id,id,date_trunc('minute',published_at) from public.collections;
      insert into public.collection_product_tags select id,id,hero_thumbnail_url,null,true,'visible' from public.collections;
      insert into public.engagement_relationship_edges values('${id(1)}','creator','${id(4)}','FOLLOW','ACTIVE');
      update public.collections set visibility='private' where creator_id='${id(3)}';
      update public.collections set moderation_state='removed' where creator_id='${id(5)}';
      update public.collections set deleted_at=now() where creator_id='${id(6)}';
      delete from public.user_public_profiles where id='${id(7)}';
      analyze public.collections; analyze public.videos; analyze public.collection_product_tags;`);
    await db.query(
      fs.readFileSync(
        path.join(__dirname, '../../supabase/migrations/20261222190000_discovery_batches.sql'),
        'utf8',
      ),
    );
    const query = async (sql, args) => (await db.query(sql, args)).rows[0].result;
    const page = (cursor, previews = true) =>
      query('select public.discovery_creators($1,$2,$3,$4,15,$5) result', [
        id(1),
        id(8),
        cursor?.at,
        cursor?.id,
        previews,
      ]);
    const one = await page(),
      two = await page(one.next);
    assert.equal(new Set([...one.items, ...two.items].map((i) => i.creator.userId)).size, 30);
    assert.equal((await page(null, false)).items[0].previewUrls.length, 0);
    assert.equal(one.items[0].previewUrls.length, 3);
    const all = [...one.items, ...two.items];
    for (let cursor = two.next; cursor; ) {
      const next = await page(cursor);
      all.push(...next.items);
      cursor = next.next;
      assert(all.length <= 1000);
    }
    assert.equal(all.length, 993);
    assert.equal(new Set(all.map((i) => i.creator.userId)).size, 993);
    assert.deepEqual(
      all.filter((i) => i.creator.isFollowing).map((i) => i.creator.userId),
      [id(4)],
    );
    const summaries = () =>
      query('select public.discovery_summaries($1,$2,$3) result', [
        id(1),
        [9, 2, 3, 4, 5, 6, 7].map(id),
        [4, 3, 2].map(id),
      ]);
    const batch = await summaries();
    assert.deepEqual(
      batch.collections.map((c) => c.id),
      [id(9), id(4)],
    );
    assert.equal(batch.shelves.length, 1);
    assert.equal(batch.shelves[0].previewUrls.length, 8);
    assert.equal(batch.shelves[0].productCount, 10);
    assert.equal(
      await query(
        "select has_function_privilege('authenticated','public.discovery_creators(uuid,uuid,timestamptz,uuid,int,boolean)','execute') result",
      ),
      false,
    );
    const times = [];
    for (let n = 0; n < 30; n++) {
      const t = performance.now();
      await page();
      times.push(performance.now() - t);
    }
    // Serialize equivalent public responses for the same profiles and three
    // previews. Omit legacy feed, product and follow requests and HTTP headers.
    const old = one.items.reduce((n, row) => {
      const c = row.creator;
      const user = {
        id: c.userId,
        username: c.username,
        displayName: c.displayName,
        profilePhotoUrl: c.avatarUrl,
        bio: null,
        websiteUrl: null,
        socialLinks: {},
        creatorStatus: 'ACTIVE',
        isCreator: true,
        accountType: 'personal',
        joinedAt: '2026-01-01T00:00:00.000Z',
        publicStats: {
          followersCount: c.followersCount,
          followingCount: 0,
          collectionCount: 10,
          totalReelLikesReceived: 0,
        },
      };
      const collections = row.previewUrls.map((heroThumbnailUrl) => {
        const number = heroThumbnailUrl.split('/').pop();
        return {
          id: id(number),
          slug: 'slug' + number,
          title: 'Title ' + number,
          status: 'published',
          visibility: 'public',
          publishedAt: '2026-01-01T00:00:00.000Z',
          heroThumbnailUrl,
          productTagCount: 1,
          creator: {
            id: c.userId,
            username: c.username,
            displayName: c.displayName,
            avatarUrl: c.avatarUrl,
          },
          counters: { views: 1, saves: 2 },
        };
      });
      return n + bytes({ user }) + bytes({ collections, nextCursor: null });
    }, 0);
    console.log({
      creators: all.length,
      msP95: times.sort((a, b) => a - b)[28],
      batchBytes: bytes(one),
      legacyJsonBytes: old,
      reductionPercent: (100 * (1 - bytes(one) / old)).toFixed(1),
    });
  } finally {
    await db.query('rollback');
    await db.end();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
