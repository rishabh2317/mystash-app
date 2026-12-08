-- A reviewed file and its file-specific display license may accompany an existing venue.
ALTER TABLE public.places ADD COLUMN official_photo jsonb
  CHECK (official_photo IS NULL OR jsonb_typeof(official_photo)='object');
