/** User domain types — mirrors USER_DOMAIN_SPEC.md V1. */

export const USER_SCHEMA_VERSION = 1;

export const USERNAME_RESERVATION_DAYS = 90;

export type AccountStatus =
  | 'CREATED'
  | 'ACTIVE'
  | 'SUSPENDED'
  | 'DELETED'
  | 'ARCHIVED';

export type CreatorStatus = 'NONE' | 'ONBOARDING' | 'ACTIVE' | 'SUSPENDED';

export type AccountType = 'personal' | 'business';

export type MaterializedUserCounters = {
  followersCount: number;
  followingCount: number;
  collectionCount: number;
  countersUpdatedAt: string | null;
};

export type User = {
  id: string;
  createdAt: string;
  updatedAt: string;
  authProvider: string | null;
  username: string;
  displayName: string | null;
  profilePhotoUrl: string | null;
  bio: string | null;
  websiteUrl: string | null;
  socialLinks: Record<string, string>;
  accountStatus: AccountStatus;
  creatorStatus: CreatorStatus;
  accountType: AccountType;
  country: string | null;
  language: string | null;
  timezone: string | null;
  /** When country was last set from device location (ISO timestamp). */
  countryDetectedAt: string | null;
  /** When location was last checked (ISO timestamp). */
  lastLocationCheckAt: string | null;
  /** location = auto; manual = user override; null = unset/legacy. */
  countrySource: 'location' | 'manual' | null;
  joinedAt: string;
  deletedAt: string | null;
  emailMirrored: string | null;
  followersCount: number;
  followingCount: number;
  collectionCount: number;
  countersUpdatedAt: string | null;
  schemaVersion: number;
  extensions: Record<string, unknown>;
};

/** Computed convenience — never stored as domain SoT. */
export function isCreator(user: Pick<User, 'creatorStatus'>): boolean {
  return user.creatorStatus === 'ACTIVE';
}

export function hasPublicProfile(user: User | null): user is User {
  return !!user && user.accountStatus === 'ACTIVE' && !user.deletedAt && isCreator(user);
}

/** Fields safe to return from GET /users/by-username and public.user_public_profiles. */
export const PUBLIC_USER_PROFILE_FIELDS = [
  'id',
  'username',
  'displayName',
  'profilePhotoUrl',
  'bio',
  'websiteUrl',
  'socialLinks',
  'creatorStatus',
  'isCreator',
  'accountType',
  'joinedAt',
  'publicStats',
] as const;

export const PRIVATE_USER_FIELDS = [
  'emailMirrored',
  'accountStatus',
  'authProvider',
  'country',
  'language',
  'timezone',
  'countryDetectedAt',
  'lastLocationCheckAt',
  'countrySource',
] as const;

export type PublicUserProfile = {
  id: string;
  username: string;
  displayName: string | null;
  profilePhotoUrl: string | null;
  bio: string | null;
  websiteUrl: string | null;
  socialLinks: Record<string, string>;
  creatorStatus: CreatorStatus;
  isCreator: boolean;
  accountType: AccountType;
  joinedAt: string;
  publicStats: {
    followersCount: number;
    followingCount: number;
    collectionCount: number;
    /** Sum of active LIKE edges across eligible/public Reel projections. */
    totalReelLikesReceived: number;
  };
};

export type UserSettings = PublicUserProfile & {
  shoppingLocale?: string | null;
  emailMirrored: string | null;
  accountStatus: AccountStatus;
  country: string | null;
  language: string | null;
  timezone: string | null;
  countryDetectedAt: string | null;
  lastLocationCheckAt: string | null;
  countrySource: 'location' | 'manual' | null;
  authProvider: string | null;
};

export type UsernameReservation = {
  id: string;
  username: string;
  userId: string;
  redirectToUsername: string;
  reservedUntil: string;
  isActive: boolean;
  createdAt: string;
};

export function toPublicProfile(user: User): PublicUserProfile {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    profilePhotoUrl: user.profilePhotoUrl,
    bio: user.bio,
    websiteUrl: user.websiteUrl,
    socialLinks: user.socialLinks,
    creatorStatus: user.creatorStatus,
    isCreator: isCreator(user),
    accountType: user.accountType,
    joinedAt: user.joinedAt,
    publicStats: {
      followersCount: user.followersCount,
      followingCount: user.followingCount,
      collectionCount: user.collectionCount,
      totalReelLikesReceived: 0,
    },
  };
}

export function toSettings(user: User): UserSettings {
  return {
    ...toPublicProfile(user),
    shoppingLocale:typeof user.extensions.shoppingLocale==='string'?user.extensions.shoppingLocale:null,
    emailMirrored: user.emailMirrored,
    accountStatus: user.accountStatus,
    country: user.country,
    language: user.language,
    timezone: user.timezone,
    countryDetectedAt: user.countryDetectedAt,
    lastLocationCheckAt: user.lastLocationCheckAt,
    countrySource: user.countrySource,
    authProvider: user.authProvider,
  };
}
