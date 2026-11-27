import type { Publication, StashSettings } from '@/src/services/publicStashApi';

export type PublicationTab = 'products' | 'places';
export type PublicationEdit = { tab: PublicationTab; membership: Publication; published: boolean };
export type PublicationDraft = Record<string, PublicationEdit>;

export function editPublication(draft: PublicationDraft, tab: PublicationTab, membership: Publication, published: boolean): PublicationDraft {
  const next = { ...draft };
  if (!membership.itemId || published === membership.published) delete next[membership.membershipId];
  else next[membership.membershipId] = { tab, membership, published };
  return next;
}

export function reconcilePublicationDraft(draft: PublicationDraft, settings: StashSettings): PublicationDraft {
  const next: PublicationDraft = {};
  for (const edit of Object.values(draft)) {
    const current = settings[edit.tab].find(item => item.membershipId === edit.membership.membershipId);
    if (current && current.itemId === edit.membership.itemId && current.namespace === edit.membership.namespace) {
      Object.assign(next, editPublication({}, edit.tab, current, edit.published));
    }
  }
  return next;
}
