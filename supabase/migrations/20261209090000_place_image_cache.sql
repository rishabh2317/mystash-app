-- Only licensed, canonical venue thumbnails enter this bucket. Service-role writes only.
insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('venue-thumbnails','venue-thumbnails',true,4194304,array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;
alter table public.places
  add column public_image_result jsonb,
  add column public_image_lookup_after timestamptz not null default '-infinity';

-- Keep writes service-only even if another bucket later grants wider write access.
create policy venue_thumbnail_service_write on storage.objects as restrictive
  for insert to anon,authenticated with check (bucket_id <> 'venue-thumbnails');
create policy venue_thumbnail_service_update on storage.objects as restrictive
  for update to anon,authenticated using (bucket_id <> 'venue-thumbnails')
  with check (bucket_id <> 'venue-thumbnails');
create policy venue_thumbnail_service_delete on storage.objects as restrictive
  for delete to anon,authenticated using (bucket_id <> 'venue-thumbnails');
