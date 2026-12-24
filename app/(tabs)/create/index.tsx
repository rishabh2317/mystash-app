import { getYouTubeThumbnailUrl } from '@/src/utils/videoUtils';
import { saveStudioProduct } from '@/src/services/curation';
import { pickAndNormalizeAvatar, uploadCreatorProductImage } from '@/src/services/profilePhotoUpload';
import { shareCollection } from '@/src/services/shareLinks';
import { StatusBar } from 'expo-status-bar';
import { CreatorThumbnail, StudioIntro } from '@/components/creator/CreatorPanel';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { BUTTON, ICON } from '@/src/theme/controls';
import { EmptyState } from '@/components/status/EmptyState';
import { useAuth } from '@/contexts/AuthContext';
import { CreateInlineNotice } from '@/components/create/CreateInlineNotice';
import { CreateScreenShell } from '@/components/create/CreateScreenShell';
import { CreateSignedOutState } from '@/components/create/CreateSignedOutState';
import { CreateStudioLibraryPicker } from '@/components/create/CreateStudioLibraryPicker';
import { configureStudioStageAnimation } from '@/components/create/CreateStudioStage';
import { CreateStudioStepper } from '@/components/create/CreateStudioStepper';
import { CreateProductLinks } from '@/components/create/CreateProductLinks';
import { StagedProgressIndicator } from '@/components/create/StagedProgressIndicator';
import { PublishConfirmSheet } from '@/components/create/PublishConfirmSheet';
import { PublishSuccessScreen } from '@/components/create/PublishSuccessScreen';
import { StatusBlock } from '@/components/status/StatusBlock';
import { ActionButton } from '@/components/ui/ActionButton';
import { Text } from '@/components/ui/Text';
import { Ionicons } from '@expo/vector-icons';
import {
  appendManualProductsToIngest,
  INGEST_ASYNC_POLL_INTERVAL_MS,
  listUserDraftIngests,
  loadOrResumeIngestDraft,
  normalizeIngestError,
  publishIngestSelection,
  rejectIngestRequest,
  fetchStudioVideo,
  saveCollectionDraft,
  submitManualProductLinks,
  updateIngestVideoTitle,
  type UserDraftIngestSummary,
} from '@/src/services/curation';
import { ensureMe, type UserSettingsViewModel } from '@/src/services/userApi';
import { PRIMARY_ACTION_COLORS, raisedCardChrome } from '@/src/theme/tokens';
import { useThemeTokens } from '@/src/theme/useThemeTokens';
import { typeStyle } from '@/src/theme/typography';
import { CREATE_COPY, draftResumeStatusLabel } from '@/src/ui/createCopy';
import { createFieldColors } from '@/src/ui/createChrome';
import { segmentCreateDrafts, type CreateDraftSegment } from '@/src/ui/createDraftSegments';
import { createUnsupportedUrlFieldError } from '@/src/ui/createFeedback';
import { selectedProductsCanPublish } from '@/src/services/reviewResolution';
import { ingestEditorShowsProcessing } from '@/src/ui/createHandoff';
import { mapVideoExtractionStages } from '@/src/ui/ingestProgressStages';
import {
  abandonCreateFlow,
  completeCreateFlow,
  exitCreateFlowAfterSuccess,
  exitCreateFlowToCollection,
  exitCreateFlowToCreateAnother,
  useCreateFlowReset,
} from '@/src/state/createFlowSession';
import { isCurationDraftPublished, removeCurationDraft } from '@/src/state/curationDraftStore';
import { requestFeedReload } from '@/src/services/feedRefresh';
import { maybePromptForPush } from '@/src/notifications/permissionPrompt';
import {
  buildPublishConfirmSummary,
  type PublishRitualPhase,
  publishProductCountLabel,
  resolvePublishSuccessCollectionId,
} from '@/src/ui/createPublishRitual';
import { usePrefersReducedMotion } from '@/src/ui/usePrefersReducedMotion';
import {
  studioExtractedProducts,
  studioIncludedExtractedProducts,
  studioProductSourceLabel,
  studioProductsSummaryLabel,
  studioRelativeTime,
  studioShowsNoProductsFound,
  studioStepUnlocked,
  type StudioProductSource,
  type StudioStepId,
} from '@/src/ui/createStudioFlow';
import type { DraftProduct, IngestDraftPayload } from '@/src/types/curation';
import { useStudioWorkspace } from '@/src/hooks/useStudioWorkspace';
import { moveStudioProduct, orderedProducts, parseStudioLinkInput } from '@/src/ui/createProductLinks';
import { studioVideo } from '@/backend/src/pipeline/studioVideo';
import { StudioVideoCard } from '@/components/create/StudioVideoCard';
import { useFocusEffect, useIsFocused } from '@react-navigation/native';
import { Redirect, Stack, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, Keyboard, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { TopBar } from '@/components/chrome/TopBar';
import { FormSheet } from '@/components/ui/FormSheet';
import { useHeaderHeight } from '@react-navigation/elements';
import { TextInput } from '@/components/ui/TextInput';
import { appAlerts as Alert } from '@/src/ui/appAlert';

type SelectedVideo = {
  loading?: boolean;
  sourceUrl: string;
  title?: string;
  thumbnail?: string;
  platform?: string;
};

function ProductTool({ label, icon, double, disabled, onPress }: {
  label: string;
  icon: 'chevron-up' | 'chevron-down' | 'trash-outline';
  double?: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  const tokens = useThemeTokens();
  const color = icon === 'trash-outline' ? tokens.color.danger : tokens.color.textMuted;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }}
      disabled={disabled} onPress={onPress}
      style={({ pressed }) => ({
        width: BUTTON.touchTarget, height: BUTTON.touchTarget, alignItems: 'center', justifyContent: 'center',
        opacity: disabled ? 0.3 : pressed ? tokens.motion.pressOpacity : 1,
      })}>
      <Ionicons name={icon} size={ICON.card} color={color} />
      {double && <Ionicons name={icon} size={ICON.card} color={color} style={{ marginTop: -tokens.space.sm }} />}
    </Pressable>
  );
}

export default function CreateSubmitScreen() {
  const { user } = useAuth();
  return <CreatorEditor key={user?.id ?? 'guest'} />;
}

function CreatorEditor() {
  const router = useRouter();
  const focused = useIsFocused();
  const { user, loading: authLoading } = useAuth();
  const tokens = useThemeTokens();
  const styles = useMemo(() => createStudioStyles(tokens), [tokens]);
  const reduceMotion = usePrefersReducedMotion();

  const [me, setMe] = useState<UserSettingsViewModel | null>(null);
  const [meLoading, setMeLoading] = useState(true);
  const [resumeDrafts, setResumeDrafts] = useState<UserDraftIngestSummary[]>([]);
  const [draftsLoading, setDraftsLoading] = useState(false);

  const [pasteUrl, setPasteUrl] = useState('');
  const [selectedVideo, setSelectedVideo] = useState<SelectedVideo | null>(null);
  const [draft, setDraft] = useState<IngestDraftPayload | undefined>();
  const workspace = useStudioWorkspace(user?.id, draft?.ingestId);
  const { input: linkInput, order, excluded } = workspace.data;
  const [showDrafts, setShowDrafts] = useState(false);
  const [composerOpen, openComposer] = useState(false);
  const [retrying, setRetrying] = useState('');
  const [productSources, setProductSources] = useState<Record<string, StudioProductSource>>({});
  const addLinksLock = useRef(false);
  const titleEdited = useRef(false);
  const [storyTitle, setStoryTitle] = useState('');
  const [storyCaption, setStoryCaption] = useState('');
  const [busy, setBusy] = useState(false);

  const [editProduct, setEditProduct] = useState<{
    id: string;
    name: string;
    price: string;
    currency: string;
    photo?: string;
  } | null>(null);
  const [addingLink, setAddingLink] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [activeStep, setActiveStep] = useState<StudioStepId>('products');
  const [publishPhase, setPublishPhase] = useState<PublishRitualPhase>('idle');
  const [publishedCollectionId, setPublishedCollectionId] = useState<string | null>(null);
  const [publishedTitle, setPublishedTitle] = useState('');
  const [publishedProductCount, setPublishedProductCount] = useState(0);
  const [publishedCoverUrl, setPublishedCoverUrl] = useState<string | null>(null);
  const publishLock = useRef(false);
  const publishEpoch = useRef(0);
  const publishOwner = useRef(user?.id);
  publishOwner.current = user?.id;
  useEffect(() => {
    publishEpoch.current += 1;
    publishLock.current = false;
    setPublishPhase('idle');
    setBusy(false);
    setDraft(undefined);
    setEditProduct(null);
    setRetrying('');
    setAddingLink(false);
    addLinksLock.current = false;
    setSelectedVideo(null);
    setStoryTitle('');
    setStoryCaption('');
    setPasteUrl('');
    setResumeDrafts([]);
    setShowDrafts(false);
    setActiveStep('products');
    setFormError(null);
  }, [user?.id]);

  const headerHeight = useHeaderHeight();
  const [expandedTitle, expandTitle] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  useFocusEffect(
    useCallback(() => {
      if (!showDrafts) return;
      const back = BackHandler.addEventListener('hardwareBackPress', () => {
        setShowDrafts(false);
        return true;
      });
      return () => back.remove();
    }, [showDrafts]),
  );

  const isActiveCreator = me?.creatorStatus === 'ACTIVE';
  const pasteValid = !!studioVideo(pasteUrl);
  const pasteField = createFieldColors(tokens, { invalid: Boolean(pasteUrl.trim()) && !pasteValid });
  const titleField = createFieldColors(tokens);
  const video = studioVideo(selectedVideo?.sourceUrl);
  const hasVideo = Boolean(video);
  const extractedProducts = useMemo(
    () => orderedProducts(studioExtractedProducts(draft?.products), order), [draft?.products, order],
  );
  const selectedProducts = useMemo(() => Object.fromEntries(
    extractedProducts.map(p => [p.id, !excluded.includes(p.id)]),
  ), [extractedProducts, excluded]);
  const includedProducts = useMemo(
    () => studioIncludedExtractedProducts(extractedProducts, selectedProducts),
    [extractedProducts, selectedProducts],
  );
  const incomplete = includedProducts.some((p) => p.creatorState?.startsWith('pending_'));
  const hasProducts = workspace.ready && includedProducts.length > 0 && !incomplete && !editProduct;
  const progress = { hasVideo, hasProducts };
  const canPublish = Boolean(hasVideo && !selectedVideo?.loading && workspace.ready && !linkInput.trim() && draft && selectedProductsCanPublish(draft.products, selectedProducts));
  const processing = Boolean(draft && ingestEditorShowsProcessing(draft));
  const urlFieldError = createUnsupportedUrlFieldError(pasteUrl, pasteValid);
  const segmentedDrafts = useMemo(() => segmentCreateDrafts(resumeDrafts), [resumeDrafts]);

  const refreshMe = useCallback(() => {
    if (!user) {
      setMe(null);
      return;
    }
    setMeLoading(true);
    ensureMe()
      .then(setMe)
      .catch(() => {
        setMe(null);
      })
      .finally(() => setMeLoading(false));
  }, [user]);

  const refreshResumeList = useCallback(() => {
    if (!user) return;
    setDraftsLoading(true);
    listUserDraftIngests()
      .then((rows) => {
        if (publishOwner.current === user.id) setResumeDrafts(rows.filter(row => !isCurationDraftPublished(row.id)));
      })
      .finally(() => setDraftsLoading(false));
  }, [user]);

  useCreateFlowReset(
    useCallback(() => {
      setPasteUrl('');
      setSelectedVideo(null);
      setDraft(undefined);
      setEditProduct(null);
      setProductSources({});
      openComposer(false);
      setStoryTitle('');
      setStoryCaption('');
      setBusy(false);
      setAddingLink(false);
      setFormError(null);
      setActiveStep('products');
      setPublishPhase('idle');
      publishLock.current = false;
      addLinksLock.current = false;
      publishEpoch.current += 1;
    }, []),
  );

  useFocusEffect(
    useCallback(() => {
      refreshMe();
      refreshResumeList();
    }, [refreshMe, refreshResumeList]),
  );

  useEffect(() => {
    if (!draft?.ingestId || draft.platform === 'collection') return;
    setStoryTitle(prev => prev || draft.videoTitle || '');
  }, [draft?.ingestId, draft?.videoTitle, draft?.platform]);

  const videoUrl = selectedVideo?.sourceUrl;
  useEffect(() => {
    if (!videoUrl) return;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 7000);
    let active = true;
    const finish = (data: { title?: string; thumbnail?: string }) => {
      clearTimeout(timeout);
      if (!active) return;
      setSelectedVideo(prev => prev?.sourceUrl === videoUrl ? {
        ...prev, loading: false, title: data.title || prev.title,
        thumbnail: data.thumbnail || prev.thumbnail || getYouTubeThumbnailUrl(videoUrl, 'high') || undefined,
      } : prev);
      if (data.title && !titleEdited.current) setStoryTitle(data.title);
    };
    fetchStudioVideo(videoUrl, controller.signal).then(finish, () => finish({}));
    return () => {
      active = false;
      clearTimeout(timeout);
      controller.abort();
    };
  }, [videoUrl]);

  useEffect(() => {
    if (!draft?.ingestId || busy || addingLink) return;
    let cancelled = false;
    const tick = () => {
      void loadOrResumeIngestDraft(draft.ingestId)
        .then((next) => {
          if (!cancelled && next) {
            setDraft(next);
            if (next.platform !== 'collection' && (next.thumbnail || next.videoTitle)) {
              setSelectedVideo((prev) =>
                prev
                  ? {
                      ...prev,
                      thumbnail: next.thumbnail || prev.thumbnail,
                      title: next.videoTitle || prev.title,
                      platform: next.platform || prev.platform,
                    }
                  : prev,
              );
            }
          }
        })
        .catch(() => undefined);
    };
    tick();
    if (!processing) {
      return () => {
        cancelled = true;
      };
    }
    const interval = setInterval(tick, INGEST_ASYNC_POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [draft?.ingestId, draft?.status, draft?.extractionPending, draft?.products.length, processing, busy, addingLink]);

  // One read after each scheduled retry window, only for visible, unfinished drafts.
  const awaitingRetry = draft?.products.some((p) =>
    ['pending_limited', 'pending_timeout', 'pending_transient', 'stale'].includes(p.creatorState ?? ''),
  );
  useEffect(() => {
    if (!focused || busy || addingLink || editProduct || !draft?.ingestId || !awaitingRetry) return;
    let closed = false;
    const timers = [80, 210, 460].map((seconds) =>
      setTimeout(() => {
        void loadOrResumeIngestDraft(draft.ingestId)
          .then((next) => {
            if (next && !closed) setDraft(next);
          })
          .catch(() => undefined);
      }, seconds * 1000),
    );
    return () => {
      closed = true;
      timers.forEach(clearTimeout);
    };
  }, [focused, busy, addingLink, editProduct, draft?.ingestId, awaitingRetry]);

  const pendingLinks = Boolean(linkInput.trim());
  const selectStep = useCallback(
    (step: StudioStepId) => {
      if (busy || addingLink || !studioStepUnlocked(step, { hasVideo, hasProducts })) return;
      if (step !== 'products' && pendingLinks) {
        setFormError('Extract products or clear the remaining links before continuing.');
        return;
      }
      configureStudioStageAnimation(reduceMotion);
      Keyboard.dismiss();
      setActiveStep(step);
    },
    [hasProducts, hasVideo, reduceMotion, busy, addingLink, pendingLinks],
  );

  const applyVideo = (video: SelectedVideo) => {
    const identity = studioVideo(video.sourceUrl);
    if (!identity) {
      setFormError('Choose a YouTube video or Instagram Reel.');
      return;
    }
    Keyboard.dismiss();
    setFormError(null);
    titleEdited.current = false;
    setStoryTitle(video.title || '');
    setSelectedVideo({ ...video, loading: true, sourceUrl: identity.canonicalUrl, platform: identity.platform });
    setPasteUrl('');
  };

  useEffect(() => {
    if (!draft || draft.platform !== 'collection' || busy || selectedVideo?.loading) return;
    const timer = setTimeout(() => {
      void saveCollectionDraft(
        draft.ingestId,
        storyTitle,
        storyCaption,
        selectedVideo?.sourceUrl ?? '',
        selectedVideo?.thumbnail,
      ).catch(() => setFormError('Could not save your changes. Check your connection.'));
    }, 500);
    return () => clearTimeout(timer);
  }, [draft, storyTitle, storyCaption, selectedVideo, busy]);

  const tagNewProducts = (products: DraftProduct[], source: StudioProductSource) => {
    setProductSources((prev) => {
      const next = { ...prev };
      for (const product of products) {
        if (product.id && next[product.id] === undefined) next[product.id] = source;
      }
      return next;
    });
  };

  const retryPreview = async (id: string) => {
    if (!draft || busy || editProduct || addLinksLock.current) return;
    const epoch = publishEpoch.current;
    addLinksLock.current = true;
    setRetrying(id);
    setBusy(true);
    setFormError(null);
    try {
      const next = await saveStudioProduct(draft.ingestId, id, { retryPreview: true });
      if (epoch === publishEpoch.current) setDraft(next);
    } catch (error) {
      if (epoch === publishEpoch.current) setFormError(normalizeIngestError(error));
    } finally {
      if (epoch === publishEpoch.current) {
        setRetrying('');
        setBusy(false);
        addLinksLock.current = false;
      }
    }
  };

  const saveProduct = async () => {
    if (!user || busy || !draft || !editProduct || addingLink || addLinksLock.current) return;
    const epoch = publishEpoch.current;
    addLinksLock.current = true;
    setBusy(true);
    setFormError(null);
    try {
      const { id, name, price, currency, photo } = editProduct;
      const image = photo ? await uploadCreatorProductImage(user.id, photo) : undefined;
      if (epoch !== publishEpoch.current) return;
      const updated = await saveStudioProduct(draft.ingestId, id, { name, price, currency, image });
      if (epoch !== publishEpoch.current) return;
      setDraft(updated);
      setEditProduct(null);
    } catch (error) {
      if (epoch === publishEpoch.current) setFormError(normalizeIngestError(error));
    } finally {
      if (epoch === publishEpoch.current) {
        setBusy(false);
        addLinksLock.current = false;
      }
    }
  };

  const onAddProductLink = async () => {
    if (addLinksLock.current || addingLink || busy || processing) return;
    if (editProduct) {
      setFormError('Save or cancel your product changes first.');
      return;
    }
    setFormError(null);
    const links = parseStudioLinkInput(linkInput);
    if (!links.valid) {
      setFormError(CREATE_COPY.productLinksCheck);
      return;
    }
    const epoch = publishEpoch.current;
    let failed: string[] = [];
    let skipped = links.duplicates.length;
    let destination = draft?.ingestId;
    const videoUrl = '';
    Keyboard.dismiss();
    addLinksLock.current = true;
    setAddingLink(true);
    try {
      if (draft?.ingestId) {
        const res = await appendManualProductsToIngest(draft.ingestId, links.urls);
        if (epoch !== publishEpoch.current) return;
        if (res.draft) {
          setDraft(res.draft);
          tagNewProducts(res.draft.products, 'link');
        }
        skipped += res.duplicateCount ?? 0;
        failed = res.failedProductUrls ?? [];
      } else {
        const res = await submitManualProductLinks(videoUrl, links.urls, {
          videoTitle: (storyTitle.trim() || selectedVideo?.title)?.slice(0, 200),
        });
        if (epoch !== publishEpoch.current) return;
        if (!res.ingestId || !res.draft) {
          setFormError(CREATE_COPY.manualSaveFailedInline);
          return;
        }
        destination = res.draft.ingestId;
        setDraft(res.draft);
        tagNewProducts(res.draft.products, 'link');
        skipped += res.duplicateCount ?? 0;
        failed = res.failedProductUrls ?? [];
      }
      if (skipped) {
        Alert.alert(skipped === 1 ? 'Duplicate link skipped' : 'Duplicate links skipped',
          'Each product can appear only once. We kept the first link and processed any new ones.');
      }
      workspace.update({ input: failed.join('\n') }, destination);
      openComposer(failed.length > 0);
      if (failed.length) setFormError('Some products could not be read. Retry or clear the remaining links.');
      refreshResumeList();
    } catch (e) {
      if (epoch === publishEpoch.current)
        setFormError(normalizeIngestError(e) || CREATE_COPY.manualSaveFailedInline);
    } finally {
      if (epoch === publishEpoch.current) {
        addLinksLock.current = false;
        setAddingLink(false);
      }
    }
  };

  const onDiscard = () => {
    if (publishLock.current || busy) return;
    Alert.alert(CREATE_COPY.editorDiscardConfirmTitle, CREATE_COPY.editorDiscardConfirmBody, [
      { text: CREATE_COPY.feedbackDismiss, style: 'cancel' },
      {
        text: CREATE_COPY.discardCollection,
        style: 'destructive',
        onPress: () => {
          const current = draft;
          if (current) {
            setBusy(true);
            void rejectIngestRequest(current.ingestId, current)
              .then((result) => {
                if (!result.ok) {
                  setFormError(result.error ?? 'Could not discard this draft. Please retry.');
                  return;
                }
                workspace.clear();
                removeCurationDraft(current.ingestId);
                abandonCreateFlow();
              })
              .catch((e) => setFormError(normalizeIngestError(e)))
              .finally(() => setBusy(false));
            return;
          }
          workspace.clear();
          abandonCreateFlow();
        },
      },
    ]);
  };

  const previewTitle = storyTitle.trim() || selectedVideo?.title ||
    (video ? (video.platform === 'youtube' ? 'YouTube video' : 'Instagram Reel') : 'My collection');
  const publishSummary = buildPublishConfirmSummary({
    title: previewTitle,
    productCount: includedProducts.length,
    thumbnailUrl: selectedVideo?.thumbnail,
    previewLine: CREATE_COPY.publishConfirmPreview,
  });

  const openPublishConfirm = () => {
    if (!draft || !canPublish || busy || publishPhase !== 'idle') return;
    setFormError(null);
    setPublishPhase('confirm');
  };

  const closePublishConfirm = () => {
    if (publishPhase === 'publishing') return;
    setPublishPhase('idle');
  };

  const onPublish = async () => {
    if (!draft || publishLock.current || publishPhase !== 'confirm') return;
    if (!canPublish) {
      setPublishPhase('idle');
      setFormError(
        processing || !selectedProductsCanPublish(draft.products, selectedProducts)
          ? CREATE_COPY.editorPublishResolvingBody
          : CREATE_COPY.editorPublishSelectBody,
      );
      return;
    }
    const ids = includedProducts.map(p => p.id);
    publishLock.current = true;
    const owner = user?.id,
      epoch = publishEpoch.current;
    const current = () => publishOwner.current === owner && publishEpoch.current === epoch;
    setBusy(true);
    setPublishPhase('publishing');
    setFormError(null);
    try {
      const title = storyTitle.trim();
      if (title && title !== (draft.videoTitle ?? '').trim()) {
        await updateIngestVideoTitle(draft.ingestId, title);
      }
      if (!current()) return;
      const res = await publishIngestSelection(draft.ingestId, ids, {
        ...draft,
        videoTitle: title || selectedVideo?.title || (draft.platform === 'collection' ? undefined : draft.videoTitle),
        watchUrl: selectedVideo?.sourceUrl ?? '',
        caption: storyCaption,
      });
      if (!current()) return;
      if (!res.ok) {
        setPublishPhase('idle');
        setFormError(res.error ?? CREATE_COPY.publishFailedInline);
        return;
      }
      workspace.clear();
      removeCurationDraft(draft.ingestId);
      setResumeDrafts((rows) => rows.filter((row) => row.id !== draft.ingestId));
      setDraft(undefined);
      requestFeedReload();
      setPublishedCollectionId(resolvePublishSuccessCollectionId(res.collectionId));
      setPublishedTitle(publishSummary.title);
      setPublishedProductCount(ids.length);
      setPublishedCoverUrl(selectedVideo?.thumbnail || (draft.platform === 'collection' ? null : draft.thumbnail) || null);
      setPublishPhase('success');
      void maybePromptForPush('first_publish');
    } catch (e) {
      if (!current()) return;
      setPublishPhase('idle');
      setFormError(normalizeIngestError(e) || CREATE_COPY.publishFailedInline);
    } finally {
      if (current()) {
        publishLock.current = false;
        setBusy(false);
      }
    }
  };

  if (authLoading || (user && meLoading && !me)) {
    return (
      <CreateScreenShell>
        <StatusBlock kind="loading" message={CREATE_COPY.editorLoading} fill />
      </CreateScreenShell>
    );
  }

  if (!user) {
    return (
      <CreateScreenShell>
        <CreateSignedOutState onGoToProfile={() => router.replace('/(tabs)/profile')} />
      </CreateScreenShell>
    );
  }

  if (!isActiveCreator) {
    return <Redirect href={{ pathname: '/settings/creator-onboarding', params: { from: 'studio' } }} />;
  }

  const accent = PRIMARY_ACTION_COLORS[tokens.mode];
  const draftGroups = [
    { segment: 'continue', title: CREATE_COPY.continueSectionTitle, rows: segmentedDrafts.continueCreating },
    { segment: 'processing', title: CREATE_COPY.processingSectionTitle, rows: segmentedDrafts.processing },
    { segment: 'attention', title: CREATE_COPY.attentionSectionTitle, rows: segmentedDrafts.needsAttention },
  ] as const;
  const resumeDraft = async (row: UserDraftIngestSummary) => {
    if (!row.sourceUrl.startsWith('urn:mystash:collection:')) {
      router.push(`/(tabs)/create/review?ingestId=${encodeURIComponent(row.id)}`);
      return;
    }
    const owner = user.id;
    try {
      const restored = await loadOrResumeIngestDraft(row.id);
      if (publishOwner.current !== owner) return;
      if (!restored) throw new Error('This draft is unavailable.');
      publishEpoch.current += 1;
      setEditProduct(null);
      setDraft(restored);
      setProductSources(Object.fromEntries(restored.products.map((p) => [p.id, 'link' as const])));
      openComposer(false);
      const saved = restored.videoTitle?.trim();
      const custom = saved && saved !== 'My collection' && !restored.products.some(p => p.name === saved);
      titleEdited.current = Boolean(custom);
      setStoryTitle(custom ? saved : '');
      setStoryCaption(restored.caption ?? '');
      const restoredVideo = studioVideo(restored.watchUrl);
      setSelectedVideo(restoredVideo ? {
        sourceUrl: restoredVideo.canonicalUrl, platform: restoredVideo.platform, loading: true,
        thumbnail: restored.products.some(p => p.image === restored.thumbnail) ? undefined : restored.thumbnail,
      } : null);
      setPasteUrl('');
      setFormError(null);
      setShowDrafts(false);
      setActiveStep('products');
    } catch (e) {
      Alert.alert('Could not open draft', normalizeIngestError(e));
    }
  };
  const visibleDrafts = draftGroups.flatMap((group) => group.rows);
  const resumableDraft =
    visibleDrafts.find((row) => row.id === draft?.ingestId) ??
    (visibleDrafts.length === 1 ? visibleDrafts[0] : undefined);
  const stageTitle = {
    video: 'Add your video',
    products: 'Add your products',
    publish: 'Review & publish',
  };
  const stageBody = {
    video: 'Choose a YouTube video or Instagram Reel to publish your collection.',
    products:
      'Paste your affiliate links. Your network tracks purchases and confirms commissions.',
    publish: 'Check what shoppers will see before you publish.',
  };
  const stepReady =
    activeStep === 'video'
      ? hasVideo || pasteValid
      : activeStep === 'products'
        ? hasProducts && !pendingLinks && !addingLink && !processing && !busy
        : canPublish;
  const hint =
    activeStep === 'video'
      ? hasVideo
        ? 'Video selected'
        : pasteValid ? 'Check your video before continuing.' : 'A video is required to publish.'
      : activeStep === 'products'
        ? editProduct
          ? 'Save or cancel your changes to continue.'
          : addingLink
            ? 'Adding products…'
            : pendingLinks
              ? 'Extract products or clear your links to continue.'
              : incomplete
                ? 'Complete or remove unfinished products.'
                : hasProducts
                  ? studioProductsSummaryLabel(includedProducts.length)
                  : 'Add a product to continue'
        : selectedVideo?.loading
          ? 'Getting video details…'
          : canPublish
          ? 'Review your links before publishing.'
          : CREATE_COPY.editorPublishResolvingBody;

  const draftsShortcut = () => (
    <Pressable
      accessibilityRole="button"
      disabled={busy || addingLink || !!editProduct || !workspace.ready}
      accessibilityLabel="My drafts"
      onPress={() => {
        Keyboard.dismiss();
        refreshResumeList();
        setShowDrafts(true);
      }}
      style={[styles.draftShortcut, { gap: tokens.space.xs }]}
    >
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: tokens.space.xxs,
          borderRadius: tokens.radius.pill,
          paddingVertical: tokens.space.xs,
          paddingHorizontal: tokens.space.sm,
          backgroundColor: accent.tint,
        }}
      >
        <Ionicons name="document-text-outline" size={ICON.compact} color={accent.ink} />
        <Text style={[typeStyle(tokens, 'tileTitle'), { color: accent.ink }]}>Drafts</Text>
      </View>
    </Pressable>
  );

  return (
    <CreateScreenShell>
      {focused && <StatusBar style={tokens.mode === 'titanium' ? 'dark' : 'light'} />}
      <Stack.Screen
        options={{
          header: ({ back, navigation }) => (
            <TopBar
              mode="page"
              title={CREATE_COPY.studioHeadline}
              showBack
              showBag={false}
              onBack={() =>
                showDrafts
                  ? setShowDrafts(false)
                  : back
                    ? navigation.goBack()
                    : router.replace('/(tabs)/profile')
              }
              trailing={showDrafts ? undefined : draftsShortcut()}
            />
          ),
        }}
      />
      {showDrafts ? (
        <>
          <ScrollView contentContainerStyle={{ gap: tokens.space.sm, padding: tokens.space.md }}>
            <StudioIntro step="drafts" title={CREATE_COPY.studioDraftsTitle} body={CREATE_COPY.draftsHubSub} />
            {draft && (
              <ActionButton label="New collection" variant="outlinePrimary" leadingIcon="add-outline"
                onPress={() => {
                  setDraft(undefined);
                  setEditProduct(null);
                  setSelectedVideo(null);
                  setPasteUrl('');
                  setStoryTitle('');
                  setStoryCaption('');
                  setProductSources({});
                  setFormError(null);
                  openComposer(false);
                  setShowDrafts(false);
                  setActiveStep('products');
                }} />
            )}
            {draftsLoading ? (
              <ActivityIndicator color={tokens.color.primary} />
            ) : segmentedDrafts.isEmpty ? (
              <EmptyState title={CREATE_COPY.continueEmpty} />
            ) : (
              <>
                {draftGroups.map(group => group.rows.length > 0 && (
                  <View key={group.segment} style={{ gap: tokens.space.listGap, paddingTop: tokens.space.xs }}>
                    <SectionHeader title={group.title} />
                    {group.rows.map(row => renderDraftRow(row, group.segment, tokens, () => resumeDraft(row)))}
                  </View>
                ))}
              </>
            )}
          </ScrollView>
          <View style={{ padding: tokens.space.md }}>
            <ActionButton
              variant="filled"
              label={resumableDraft ? 'Resume draft' : 'Back to Studio'}
              disabled={draftsLoading}
              onPress={() => (resumableDraft ? resumeDraft(resumableDraft) : setShowDrafts(false))}
            />
          </View>
        </>
      ) : (
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          keyboardVerticalOffset={headerHeight}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <CreateStudioStepper active={activeStep} progress={progress} onPressStep={selectStep} />
          <ScrollView
            key={activeStep}
            keyboardShouldPersistTaps="handled"
            style={styles.scroll}
            contentContainerStyle={{ padding: tokens.space.md, gap: tokens.space.md }}
          >
            {activeStep === 'publish' ? (
              <SectionHeader title={stageTitle.publish} actionLabel="Preview" actionAccessibilityLabel="Preview collection"
                onActionPress={() => { Keyboard.dismiss(); expandTitle(false); setPreviewOpen(true); }} />
            ) : <StudioIntro step={activeStep} title={stageTitle[activeStep]} body={stageBody[activeStep]} />}
            {activeStep === 'video' && (
              <>
                {!video && (
                  <>
                    <View style={{ gap: tokens.space.xs }}>
                      <Text style={typeStyle(tokens, 'tileTitle')}>Video link</Text>
                      <View
                        style={[
                          styles.fieldRow,
                          {
                            backgroundColor: pasteField.backgroundColor,
                            borderColor: pasteField.borderColor,
                            borderRadius: tokens.radius.input,
                          },
                        ]}
                      >
                        <Ionicons name="link-outline" size={ICON.inline} color={tokens.color.textMuted} />
                        <TextInput
                          value={pasteUrl}
                          onChangeText={(value) => {
                            setPasteUrl(value);
                            setFormError(null);
                          }}
                          accessibilityLabel="Video link"
                          placeholder="Paste a YouTube or Instagram Reel link"
                          placeholderTextColor={pasteField.placeholderTextColor}
                          autoCapitalize="none"
                          autoCorrect={false}
                          keyboardType="url"
                          style={[
                            styles.fieldInput,
                            {
                              color: pasteField.color,
                              fontFamily: tokens.fontFamily.regular,
                              fontSize: tokens.fontSize.body,
                              lineHeight: tokens.lineHeight.body,
                            },
                          ]}
                        />
                      </View>
                    </View>
                    {urlFieldError ? (
                      <CreateInlineNotice
                        tone="error"
                        title={CREATE_COPY.unsupportedUrlTitle}
                        body="Use a YouTube video, Short or Instagram Reel link."
                      />
                    ) : null}
                  </>
                )}
                {video && selectedVideo ? (
                  <>
                    <SectionHeader title="Selected video" actionLabel="Change" onActionPress={() => {
                      setSelectedVideo(null);
                      setStoryTitle('');
                      setPasteUrl('');
                      setFormError(null);
                    }} />
                    <StudioVideoCard url={video.canonicalUrl} title={selectedVideo.title}
                      thumbnail={selectedVideo.thumbnail} />
                    <Text style={typeStyle(tokens, 'caption')}>{selectedVideo.loading ? 'Getting video details…' : video.canonicalUrl}</Text>
                  </>
                ) : !pasteValid ? (
                  <>
                    <SectionHeader title={CREATE_COPY.libraryStepTitle} />
                    <CreateStudioLibraryPicker appearance="studio" onSelect={applyVideo} />
                  </>
                ) : <StudioVideoCard url={pasteUrl} />}
              </>
            )}
            {activeStep === 'products' && (
              <>
                {draft && processing && (
                  <View style={[raisedCardChrome(tokens), { padding: tokens.space.cardPadding }]}>
                    <StagedProgressIndicator appearance="studio" stages={mapVideoExtractionStages(draft)}
                      hint={CREATE_COPY.editorProcessingHint} />
                  </View>
                )}
                {!!workspace.warning && <CreateInlineNotice tone="warning" body={workspace.warning} />}
                {!workspace.ready ? <ActivityIndicator color={tokens.color.primary} /> :
                  extractedProducts.length > 0 && !composerOpen && !pendingLinks ? (
                    <ActionButton label="Add more products" leadingIcon="add-outline" variant="outlinePrimary"
                      disabled={busy || processing || !!editProduct} onPress={() => openComposer(true)} />
                  ) : (
                    <CreateProductLinks
                      key={draft?.ingestId ?? 'new'}
                      onClose={extractedProducts.length ? () => openComposer(false) : undefined}
                      value={linkInput}
                      pending={addingLink}
                      disabled={busy || processing || !!editProduct}
                      onChange={(value) => {
                        workspace.update({ input: value });
                        setFormError(null);
                      }}
                      onSubmit={() => void onAddProductLink()}
                    />
                )}
                {draft?.status === 'failed' && (
                  <CreateInlineNotice
                    tone="error"
                    title="Couldn’t find products"
                    body={draft.errorMessage || 'Try again or add product links above.'}
                  />
                )}
                {extractedProducts.length > 0 && (
                  <Text style={typeStyle(tokens, 'sectionTitle')}>
                    {studioProductsSummaryLabel(includedProducts.length)}
                  </Text>
                )}
                {extractedProducts.length > 0 ? (
                  <View style={{ gap: tokens.space.sm }}>
                    {extractedProducts.map((product) => {
                      const pending = product.creatorState?.startsWith('pending_');
                      const included = selectedProducts[product.id] !== false;
                      const editing = editProduct?.id === product.id;
                      const index = includedProducts.findIndex(p => p.id === product.id);
                      const move = (direction: 'up' | 'down' | 'first') =>
                        workspace.update({ order: moveStudioProduct(
                          includedProducts.map(p => p.id), product.id, direction,
                        ) });
                      const locked = busy || addingLink || !!editProduct || !workspace.ready;
                      return (
                        <View
                          key={product.id}
                          style={[
                            raisedCardChrome(tokens),
                            { padding: tokens.space.sm, gap: tokens.space.xs },
                          ]}
                        >
                          <View style={[styles.previewRow, { opacity: included ? 1 : 0.6 }]}>
                            <CreatorThumbnail
                              uri={(editing && editProduct?.photo) || product.image}
                              product
                            />
                            <View style={{ flex: 1, gap: tokens.space.xxs }}>
                              <Text numberOfLines={2} ellipsizeMode="clip" accessibilityLabel={product.name}
                                style={typeStyle(tokens, 'tileTitle')}>
                                {product.name}
                              </Text>
                              <Text style={typeStyle(tokens, 'tileMeta')}>
                                {!included
                                  ? 'Excluded'
                                  : pending
                                    ? 'Details needed'
                                    : product.creatorState === 'stale'
                                      ? 'Previously saved · Check details'
                                      : [
                                          product.creatorState === 'edited'
                                            ? 'Your details'
                                            : studioProductSourceLabel(productSources[product.id]),
                                          product.creatorState === 'sold_out'
                                            ? 'Out of stock'
                                            : product.price === '—' ? 'Price unavailable' : product.price,
                                        ].join(' · ')}
                              </Text>
                            </View>
                            {!included && <ActionButton label="Include" accessibilityLabel={'Include ' + product.name}
                              disabled={locked} variant="quiet" onPress={() =>
                                workspace.update({ excluded: excluded.filter(id => id !== product.id) })} />}
                          </View>
                          {included && (
                            <>
                              {pending && (
                                <Text style={typeStyle(tokens, 'caption')}>
                                  {product.creatorState === 'pending_limited'
                                    ? 'The store is limiting requests.'
                                    : product.creatorState === 'pending_blocked'
                                      ? 'The store blocked the preview.'
                                      : 'We couldn’t read this product.'}{' '}
                                  Your link is saved. Add the name to continue.
                                </Text>
                              )}
                              {editing && editProduct ? (
                                <>
                                  {(['name', 'price', 'currency'] as const).map((field) => {
                                    const label =
                                      field === 'name'
                                        ? 'Product name'
                                        : field === 'price'
                                          ? 'Price (optional)'
                                          : 'Currency';
                                    return (
                                      <View key={field} style={{ gap: tokens.space.xxs }}>
                                        <Text style={typeStyle(tokens, 'caption')}>{label}</Text>
                                        <TextInput
                                          value={editProduct[field]}
                                          editable={!busy}
                                          accessibilityLabel={label}
                                          placeholder={field === 'currency' ? 'INR' : label}
                                          placeholderTextColor={titleField.placeholderTextColor}
                                          keyboardType={field === 'price' ? 'decimal-pad' : 'default'}
                                          maxLength={field === 'name' ? 160 : field === 'currency' ? 3 : 12}
                                          onChangeText={(value) =>
                                            setEditProduct({
                                              ...editProduct,
                                              [field]: field === 'currency' ? value.toUpperCase() : value,
                                            })
                                          }
                                          style={[
                                            styles.fieldRow,
                                            {
                                              color: titleField.color,
                                              borderColor: titleField.borderColor,
                                              backgroundColor: titleField.backgroundColor,
                                              borderRadius: tokens.radius.md,
                                              minHeight: 46,
                                            },
                                          ]}
                                        />
                                      </View>
                                    );
                                  })}
                                  <Text style={typeStyle(tokens, 'caption')}>
                                    Only use images you can share publicly. Your original affiliate link stays
                                    the same.
                                  </Text>
                                  <ActionButton
                                    variant="quiet"
                                    disabled={busy}
                                    label={editProduct.photo ? 'Remove new photo' : 'Choose photo'}
                                    onPress={async () => {
                                      try {
                                        const photo = editProduct.photo
                                          ? undefined
                                          : await pickAndNormalizeAvatar('product');
                                        if (photo !== null)
                                          setEditProduct((current) =>
                                            current?.id === product.id ? { ...current, photo } : current,
                                          );
                                      } catch (error) {
                                        setFormError(normalizeIngestError(error));
                                      }
                                    }}
                                  />
                                  <ActionButton
                                    variant="filled"
                                    label={busy ? 'Saving…' : 'Save product'}
                                    disabled={busy || editProduct.name.trim().length < 2}
                                    onPress={() => void saveProduct()}
                                  />
                                  <ActionButton
                                    variant="quiet"
                                    label="Cancel"
                                    disabled={busy}
                                    onPress={() => setEditProduct(null)}
                                  />
                                </>
                              ) : (
                                <>
                                  {(pending || product.creatorState === 'stale') && (
                                    <ActionButton label="Retry" leadingIcon="refresh-outline" variant="quiet"
                                      accessibilityLabel={'Retry preview for ' + product.name} pending={retrying === product.id}
                                      disabled={locked} onPress={() => void retryPreview(product.id)} />
                                  )}
                                  <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap',
                                    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: tokens.color.divider }}>
                                    {!!product.creatorState && (
                                      <Pressable accessibilityRole="button" disabled={locked}
                                        accessibilityLabel={(pending ? 'Add details for ' : 'Edit details for ') + product.name}
                                        style={({ pressed }) => ({
                                          flexDirection: 'row', alignItems: 'center', gap: tokens.space.xs,
                                          minHeight: BUTTON.touchTarget, flexGrow: 1, minWidth: 100,
                                          opacity: locked ? 0.4 : pressed ? tokens.motion.pressOpacity : 1,
                                        })}
                                        onPress={() => {
                                          setFormError(null);
                                          setEditProduct({
                                            id: product.id,
                                            name: pending ? '' : product.name,
                                            price: product.price?.replace(/[^0-9.]/g, '') ?? '',
                                            currency: product.currency ?? 'INR',
                                          });
                                        }}
                                      >
                                        <Ionicons name="create-outline" size={ICON.inline} color={accent.ink} />
                                        <Text style={[typeStyle(tokens, 'link'), { color: accent.ink, flexShrink: 1 }]}>
                                          {pending ? 'Add details' : 'Edit details'}
                                        </Text>
                                      </Pressable>
                                    )}
                                    <View style={{ flexDirection: 'row', alignItems: 'center', marginLeft: 'auto' }}>
                                      {includedProducts.length > 1 && (
                                        <>
                                          {index > 1 && (
                                            <ProductTool label={'Move ' + product.name + ' to first'} icon="chevron-up"
                                              double disabled={locked} onPress={() => move('first')} />
                                          )}
                                          <ProductTool label={'Move ' + product.name + ' up'} icon="chevron-up"
                                            disabled={locked || index <= 0} onPress={() => move('up')} />
                                          <ProductTool label={'Move ' + product.name + ' down'} icon="chevron-down"
                                            disabled={locked || index >= includedProducts.length - 1} onPress={() => move('down')} />
                                          <View style={{ width: StyleSheet.hairlineWidth, height: ICON.card,
                                            backgroundColor: tokens.color.divider, marginHorizontal: tokens.space.xxs }} />
                                        </>
                                      )}
                                      <ProductTool label={'Remove ' + product.name + ' from collection'} icon="trash-outline"
                                        disabled={locked} onPress={() => workspace.update({ excluded: [...excluded, product.id] })} />
                                    </View>
                                  </View>
                                </>
                              )}
                            </>
                          )}
                        </View>
                      );
                    })}
                  </View>
                ) : draft?.status !== 'failed' &&
                  studioShowsNoProductsFound({
                    hasDraft: Boolean(draft),
                    processing,
                    extracting: false,
                    extractedCount: extractedProducts.length,
                  }) ? (
                  <EmptyState
                    icon="cube-outline"
                    title={CREATE_COPY.editorNoProductsTitle}
                    body={CREATE_COPY.editorNoProductsBody}
                  />
                ) : null}

              </>
            )}
            {activeStep === 'publish' && (
              <>
                <Text style={typeStyle(tokens, 'tileTitle')}>Collection title</Text>
                <View
                  style={[
                    styles.fieldRow,
                    {
                      backgroundColor: titleField.backgroundColor,
                      borderColor: titleField.borderColor,
                      borderRadius: tokens.radius.lg,
                    },
                  ]}
                >
                  <TextInput
                    value={storyTitle}
                    onChangeText={value => { titleEdited.current = true; setStoryTitle(value); }}
                    accessibilityLabel="Collection title"
                    placeholder={selectedVideo?.loading ? 'Getting video title…' : CREATE_COPY.editorStoryTitlePlaceholder}
                    placeholderTextColor={titleField.placeholderTextColor}
                    autoCapitalize="sentences"
                    multiline
                    maxLength={200}
                    style={[
                      styles.fieldInput,
                      { textAlignVertical: "top" },
                      {
                        color: titleField.color,
                        fontFamily: tokens.fontFamily.regular,
                        fontSize: tokens.fontSize.body,
                        lineHeight: tokens.lineHeight.body,
                      },
                    ]}
                  />
                </View>

                {video && (
                  <View style={[raisedCardChrome(tokens), { padding: tokens.space.sm, gap: tokens.space.sm }]}>
                    <StudioVideoCard url={video.canonicalUrl} thumbnail={selectedVideo?.thumbnail}
                      title={selectedVideo?.title} />
                    <SectionHeader title={studioProductsSummaryLabel(includedProducts.length)}
                      actionLabel="Edit products" onActionPress={() => selectStep('products')} />
                    {includedProducts.slice(0, 3).map(product => (
                      <View style={styles.previewRow} key={product.id}>
                        <CreatorThumbnail uri={product.image} product />
                        <View style={{ flex: 1, gap: tokens.space.xxs }}>
                          <Text numberOfLines={2} style={typeStyle(tokens, 'tileTitle')}>{product.name}</Text>
                          <Text style={typeStyle(tokens, 'tilePrice')}>{studioPrice(product)}</Text>
                        </View>
                      </View>
                    ))}
                    {includedProducts.length > 3 && (
                      <Text style={typeStyle(tokens, 'caption')}>+ {includedProducts.length - 3} more in preview</Text>
                    )}
                  </View>
                )}
                <Text style={typeStyle(tokens, 'body')}>{CREATE_COPY.studioDescriptionLabel}</Text>
                <Text style={typeStyle(tokens, 'caption')}>Shown with your collection.</Text>
                <View
                  style={[
                    styles.fieldRow,
                    styles.fieldRowMultiline,
                    {
                      backgroundColor: titleField.backgroundColor,
                      borderColor: titleField.borderColor,
                      borderRadius: tokens.radius.lg,
                    },
                  ]}
                >
                  <TextInput
                    value={storyCaption}
                    onChangeText={setStoryCaption}
                    accessibilityLabel={CREATE_COPY.studioDescriptionLabel}
                    maxLength={800}
                    placeholder={CREATE_COPY.studioDescriptionPlaceholder}
                    placeholderTextColor={titleField.placeholderTextColor}
                    autoCapitalize="sentences"
                    multiline
                    style={[
                      styles.fieldInput,
                      {
                        color: titleField.color,
                        fontFamily: tokens.fontFamily.regular,
                        fontSize: tokens.fontSize.body,
                        lineHeight: tokens.lineHeight.body,
                        minHeight: 96,
                        textAlignVertical: 'top',
                      },
                    ]}
                  />
                </View>

                <CreateInlineNotice tone="info" body="Shoppers will see that you may earn a commission from your links." />
                <ActionButton
                  label={CREATE_COPY.discardCollection}
                  variant="quiet"
                  disabled={busy}
                  onPress={onDiscard}
                />
              </>
            )}
            {formError && (
              <CreateInlineNotice
                tone="error"
                body={formError}
                actionLabel={CREATE_COPY.feedbackDismiss}
                onAction={() => setFormError(null)}
              />
            )}
          </ScrollView>
          <View
            style={{
              paddingHorizontal: tokens.space.md,
              paddingVertical: tokens.space.xs,
              gap: tokens.space.xs,
              borderTopWidth: StyleSheet.hairlineWidth,
              borderColor: tokens.color.divider,
              backgroundColor: tokens.color.canvas,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.space.sm }}>
              <Ionicons accessible={false} name={stepReady
                ? 'checkmark-circle-outline' : 'lock-closed-outline'} size={ICON.metadata} color={tokens.color.textMuted} />
              <Text style={[typeStyle(tokens, 'caption'), { flex: 1 }]}>{hint}</Text>
              {!!draft?.ingestId && (
                <Text style={[typeStyle(tokens, 'tileMeta'), { color: tokens.color.successText, maxWidth: '38%' }]}>
                  Draft created
                </Text>
              )}
            </View>
            {activeStep === 'video' ? (
              <ActionButton
                variant="filled"
                label={hasVideo ? 'Review collection' : 'Use this video'}
                disabled={!stepReady}
                onPress={() => hasVideo ? selectStep('publish') : applyVideo({ sourceUrl: pasteUrl.trim() })}
              />
            ) : activeStep === 'products' ? (
              <ActionButton
                label="Continue to video"
                variant="filled"
                disabled={!stepReady}
                onPress={() => selectStep('video')}
              />
            ) : (
              <ActionButton
                label={CREATE_COPY.editorPublish}
                variant="filled"
                pending={busy || publishPhase === 'publishing'}
                disabled={!canPublish || busy || publishPhase !== 'idle'}
                onPress={openPublishConfirm}
              />
            )}
          </View>
        </KeyboardAvoidingView>
      )}
      {previewOpen && video && (
        <FormSheet title="Collection preview" onClose={() => setPreviewOpen(false)}>
          <StudioVideoCard url={video.canonicalUrl} thumbnail={selectedVideo?.thumbnail} title={selectedVideo?.title} />
          <View style={{ gap: tokens.space.xs }}>
            {previewTitle.length > 55 ? (
              <Pressable accessibilityRole="button" accessibilityState={{ expanded: expandedTitle }}
                accessibilityLabel={previewTitle} onPress={() => expandTitle(!expandedTitle)}>
                <Text numberOfLines={expandedTitle ? undefined : 2} style={typeStyle(tokens, 'featuredTitle')}>
                  {previewTitle}
                </Text>
                <Text style={[typeStyle(tokens, 'link'), { color: accent.ink }]}>{expandedTitle ? 'Show less' : 'Full title'}</Text>
              </Pressable>
            ) : <Text accessibilityRole="header" style={typeStyle(tokens, 'featuredTitle')}>{previewTitle}</Text>}
            {!!storyCaption.trim() && <Text style={typeStyle(tokens, 'body')}>{storyCaption.trim()}</Text>}
            <Text style={typeStyle(tokens, 'caption')}>The creator may earn a commission from these links.</Text>
          </View>
          <SectionHeader title={studioProductsSummaryLabel(includedProducts.length)} />
          <View style={[raisedCardChrome(tokens), { paddingHorizontal: tokens.space.md }]}>
            {includedProducts.map((product, index) => (
              <View key={product.id} style={[styles.previewRow, {
                paddingVertical: tokens.space.md, borderTopWidth: index ? StyleSheet.hairlineWidth : 0,
                borderTopColor: tokens.color.divider,
              }]}>
                <CreatorThumbnail product uri={product.image} />
                <View style={{ flex: 1, gap: tokens.space.xxs }}>
                  {!!product.merchant && <Text style={typeStyle(tokens, 'caption')}>{product.merchant}</Text>}
                  <Text numberOfLines={2} style={typeStyle(tokens, 'tileTitle')}>{product.name}</Text>
                  <Text style={typeStyle(tokens, 'tilePrice')}>{studioPrice(product)}</Text>
                </View>
              </View>
            ))}
          </View>
          <ActionButton label="Back to editing" variant="outlinePrimary" onPress={() => setPreviewOpen(false)} />
        </FormSheet>
      )}

      <PublishConfirmSheet
        visible={publishPhase === 'confirm' || publishPhase === 'publishing'}
        summary={publishSummary}
        publishing={publishPhase === 'publishing'}
        onConfirm={() => void onPublish()}
        onCancel={closePublishConfirm}
      />
      <PublishSuccessScreen
        visible={publishPhase === 'success' && focused}
        coverUrl={publishedCoverUrl}
        hasVideo={hasVideo}
        title={publishedTitle}
        productCountLabel={publishProductCountLabel(publishedProductCount)}
        canViewCollection={Boolean(publishedCollectionId)}
        onViewFeed={() => { completeCreateFlow(); exitCreateFlowAfterSuccess(router); }}
        onShare={() => {
          if (!publishedCollectionId) return;
          void shareCollection({
            collectionId: publishedCollectionId, title: publishedTitle, creatorId: user?.id,
            surface: 'creator_studio',
          }).catch(() => Alert.alert('Could not open sharing', 'You can share from your collection.'));
        }}
        onViewCollection={() => {
          completeCreateFlow();
          if (publishedCollectionId) exitCreateFlowToCollection(router, publishedCollectionId);
          else exitCreateFlowAfterSuccess(router);
        }}
        onCreateAnother={() => {
          completeCreateFlow();
          exitCreateFlowToCreateAnother(router);
        }}
      />
    </CreateScreenShell>
  );
}

function studioPrice(product: DraftProduct) {
  if (product.creatorState === 'sold_out') return 'Out of stock';
  return product.price && product.price !== '—' ? product.price : 'Check price at store';
}

function renderDraftRow(
  row: UserDraftIngestSummary,
  segment: CreateDraftSegment,
  tokens: ReturnType<typeof useThemeTokens>,
  onPress: () => void,
) {
  const styles = createStudioStyles(tokens);
  const action =
    segment === 'processing'
      ? CREATE_COPY.processingAction
      : segment === 'attention'
        ? CREATE_COPY.attentionAction
        : CREATE_COPY.continueAction;
  const updated = studioRelativeTime(row.updatedAt);
  return (
    <Pressable
      key={row.id}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${action} ${row.videoTitle || row.sourceUrl}`}
      style={({ pressed }) => [styles.draftRow, raisedCardChrome(tokens), { padding: tokens.space.sm, opacity: pressed ? tokens.motion.pressOpacity : 1 }]}
    >
      <CreatorThumbnail uri={row.thumbnail} />
      <View style={{ flex: 1, gap: tokens.space.xxs }}>
        <Text numberOfLines={2} style={[typeStyle(tokens, 'tileTitle')]}>
          {row.videoTitle || row.sourceUrl}
        </Text>
        <Text style={[typeStyle(tokens, 'tileMeta'), segment === 'attention' && { color: tokens.color.warning }]}>
          {[draftResumeStatusLabel(row.status), updated].filter(Boolean).join(' · ')}
        </Text>
      </View>
      <View style={{ maxWidth: '34%', flexDirection: 'row', alignItems: 'center', gap: tokens.space.xxs }}>
        <Text style={[typeStyle(tokens, 'link'), { flexShrink: 1 }]}>{action}</Text>
        <Ionicons name="chevron-forward-outline" size={ICON.chevron} color={tokens.color.primary} />
      </View>
    </Pressable>
  );
}

function createStudioStyles(tokens: ReturnType<typeof useThemeTokens>) { return StyleSheet.create({
  draftShortcut: { minHeight: 44, flexDirection: 'row', alignItems: 'center' },
  scroll: { flex: 1 },
  fieldRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: tokens.space.md,
    gap: tokens.space.xs,
    minHeight: tokens.space.xxl,
  },
  fieldRowMultiline: {
    alignItems: 'flex-start',
    minHeight: 112,
    paddingVertical: tokens.space.sm,
  },
  fieldInput: {
    flex: 1,
    paddingVertical: tokens.space.xs,
  },
  previewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: tokens.space.sm,
  },
  draftRow: { flexDirection: 'row', alignItems: 'center', gap: tokens.space.sm },
}); }
