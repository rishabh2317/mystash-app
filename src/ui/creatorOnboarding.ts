export type CreatorDraft = {
  name: string;
  bio: string;
  photo: string;
};

export const CREATOR_ONBOARDING_BIO_MAX = 160;

export function readCreatorDraft(raw: string | null): CreatorDraft | null {
  if (!raw) return null;
  try {
    const draft = JSON.parse(raw);
    if (draft && ['name', 'bio', 'photo'].every((key) => typeof draft[key] === 'string'))
      return { name: draft.name, bio: draft.bio, photo: draft.photo };
  } catch {
    /* Older or interrupted draft. Use the account profile. */
  }
  return null;
}

type ProfileForSetup = {
  displayName: string | null;
  bio: string | null;
  avatarUrl: string | null;
};

export function creatorProfilePatch(draft: CreatorDraft, profile: ProfileForSetup) {
  const displayName = draft.name.trim();
  if (!displayName) throw new Error('Enter a display name.');
  return {
    ...(displayName !== profile.displayName && { displayName }),
    ...(draft.bio !== (profile.bio ?? '') && { bio: draft.bio.trim() || null }),
    ...(draft.photo !== (profile.avatarUrl ?? '') && { profilePhotoUrl: draft.photo || null }),
  };
}
