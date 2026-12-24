/** Cart domain types — membership SoT; Catalog remains Product SoT. */

export type CartSourceSurface =
  | 'COLLECTION'
  | 'SEARCH'
  | 'PRODUCT_DETAILS'
  | 'OTHER'
  | 'USER_IMPORT'
  | 'PUBLIC_STASH';

export type CartItemSource = {
  creatorOffer?: boolean;
  image?: import('../../user-import/media/attribution').ImageAttribution;
  matchKind?: 'similar';
  collectionId?: string | null;
  creatorId?: string | null;
  collectionProductTagId?: string | null;
  surface?: CartSourceSurface | null;
  contentSourceId?: string | null;
  userImportId?: string | null;
};

export type CartItemRecord = {
  id: string;
  userId: string;
  catalogProductId: string | null;
  discoveredProductId: string | null;
  addedAt: string;
  updatedAt: string;
  sourceCollectionId: string | null;
  sourceCreatorId: string | null;
  sourceCollectionProductTagId: string | null;
  sourceSurface: CartSourceSurface | null;
  sourceContentSourceId: string | null;
  sourceUserImportId: string | null;
  schemaVersion: number;
  removedAt?: string | null;
  explicitActionAt?: string | null;
};

/** FE-aligned Catalog projection embedded on GET /cart (not Cart-owned SoT). */
export type CartProductProjection = {
  id: string;
  catalogProductId: string;
  title: string;
  brand: string | null;
  merchant: string | null;
  merchantProviders?: string[];
  heroImage: string | null;
  galleryImages: string[];
  description: string | null;
  shortDescription: string | null;
  specifications: Record<string, string>;
  verificationStatus: 'VERIFIED' | 'UNVERIFIED' | 'UNRESOLVED';
  availability: string | null;
  price: string | null;
  currency: string | null;
  lastVerifiedAt: string | null;
  metadataCompleteness: number | null;
  category: string | null;
};

export type CartItemAvailability = 'AVAILABLE' | 'UNAVAILABLE' | 'NO_DESTINATION';

export type CartItemView = {
  cartItemId: string;
  catalogProductId: string | null;
  discoveredProductId: string | null;
  addedAt: string;
  source: CartItemSource | null;
  availability: CartItemAvailability;
  product: CartProductProjection | null;
};

export type CartView = {
  items: CartItemView[];
  itemCount: number;
};

export type AddCartItemInput = {
  /** Internal only: automatic materialization must never undo an explicit removal. */
  automatic?: boolean;
  catalogProductId?: string | null;
  discoveredProductId?: string | null;
  source?: CartItemSource | null;
};

export type RemoveCartItemReason = 'user_remove' | 'purchase_confirmed';

export type AddCartItemResult = {
  suppressed?: boolean;
  item: CartItemRecord;
  created: boolean;
};
