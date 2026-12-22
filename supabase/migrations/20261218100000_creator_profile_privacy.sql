-- Profile discovery is opt-in through Studio activation. Public Stash uses
-- public_stash_visible_owner and its separate, explicitly published identity.
CREATE OR REPLACE VIEW public.user_public_profiles AS
SELECT id, username, display_name, profile_photo_url, bio, website_url,
       social_links, creator_status, account_type, joined_at, followers_count,
       following_count, collection_count
FROM public.users
WHERE deleted_at IS NULL AND account_status = 'ACTIVE' AND creator_status = 'ACTIVE';

COMMENT ON VIEW public.user_public_profiles IS 'Public fields for active creators only';

-- The existing trigger runs only for ACTIVE follow edges. Keep old edges
-- intact and allow unfollow, blocking and account deletion in every state.
CREATE OR REPLACE FUNCTION public.guard_blocked_follow() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM 1 FROM public.users
    WHERE id = NEW.object_id::uuid AND account_status = 'ACTIVE'
      AND creator_status = 'ACTIVE' AND deleted_at IS NULL
    FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Creator not found' USING ERRCODE = 'P0002';
  END IF;
  IF EXISTS (SELECT FROM public.profile_blocks
    WHERE (blocker = NEW.user_id AND target = NEW.object_id::uuid)
       OR (target = NEW.user_id AND blocker = NEW.object_id::uuid)) THEN
    RAISE EXCEPTION 'Follow unavailable' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_blocked_follow() FROM PUBLIC, anon, authenticated;
