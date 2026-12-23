import { StatusBar } from 'expo-status-bar';
import { CreatorThumbnail, StudioIntro } from '@/components/creator/CreatorPanel';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { ICON } from '@/src/theme/controls';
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
import { ActionChoiceRow } from '@/components/ui/ActionChoiceRow';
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
  submitIngestUrl,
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
import { createPartialProductLinksMessage, createUnsupportedUrlFieldError } from '@/src/ui/createFeedback';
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
  studioDefaultIncludeExtracted,
  studioExtractedProducts,
  studioIncludedExtractedProducts,
  studioPlatformLabel,
  studioProductSourceLabel,
  studioProductsSummaryLabel,
  studioRelativeTime,
  studioShowsNoProductsFound,
  studioStepUnlocked,
  type StudioProductSource,
  type StudioStepId,
} from '@/src/ui/createStudioFlow';
import type { DraftProduct, IngestDraftPayload } from '@/src/types/curation';
import { collectStudioProductLinks, MAX_STUDIO_PRODUCT_LINKS, type StudioProductLinkField } from '@/src/ui/createProductLinks';
import { detectPlatform, isSupportedVideoUrl } from '@/src/utils/videoUtils';
import { useFocusEffect, useIsFocused } from '@react-navigation/native';
import { Image } from 'expo-image';
import { Redirect, Stack, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, Keyboard, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { TopBar } from '@/components/chrome/TopBar';
import { FormSheet } from '@/components/ui/FormSheet';
import { useHeaderHeight } from '@react-navigation/elements';
import { TextInput } from '@/components/ui/TextInput';
import { appAlerts as Alert } from '@/src/ui/appAlert';

type SelectedVideo = {
  sourceUrl: string;
  title?: string;
  thumbnail?: string;
  platform?: string;
};

export default function CreateSubmitScreen() {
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
  const [selectedProducts, setSelectedProducts] = useState<Record<string, boolean>>({});
  const [productSources, setProductSources] = useState<Record<string, StudioProductSource>>({});
  const [linkFields, setLinkFields] = useState<StudioProductLinkField[]>([{ id: 0, value: '' }]);
  const nextLinkId = useRef(1);
  const addLinksLock = useRef(false);
  const [linkComposerOpen, setLinkComposerOpen] = useState(false);
  const [storyTitle, setStoryTitle] = useState('');
  const [storyCaption, setStoryCaption] = useState('');
  const [busy, setBusy] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [addingLink, setAddingLink] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [activeStep, setActiveStep] = useState<StudioStepId>('video');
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
  }, [user?.id]);

  const headerHeight = useHeaderHeight();
  const [showDrafts, setShowDrafts] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  useFocusEffect(useCallback(() => {
    if (!showDrafts) return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      setShowDrafts(false);
      return true;
    });
    return () => back.remove();
  }, [showDrafts]));

  const isActiveCreator = me?.creatorStatus === 'ACTIVE';
  const pasteValid = isSupportedVideoUrl(pasteUrl.trim());
  const pasteField = createFieldColors(tokens, { invalid: Boolean(pasteUrl.trim()) && !pasteValid });
  const titleField = createFieldColors(tokens);
  const hasVideo = Boolean(selectedVideo?.sourceUrl);
  const extractedProducts = useMemo(
    () => studioExtractedProducts(draft?.products),
    [draft?.products],
  );
  const includedProducts = useMemo(
    () => studioIncludedExtractedProducts(extractedProducts, selectedProducts),
    [extractedProducts, selectedProducts],
  );
  const hasProducts = includedProducts.length > 0;
  const progress = { hasVideo, hasProducts };
  const canPublish = Boolean(draft && selectedProductsCanPublish(draft.products, selectedProducts));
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
      .then((rows) => setResumeDrafts(rows.filter((row) => !isCurationDraftPublished(row.id))))
      .finally(() => setDraftsLoading(false));
  }, [user]);

  useCreateFlowReset(
    useCallback(() => {
      setPasteUrl('');
      setSelectedVideo(null);
      setDraft(undefined);
      setSelectedProducts({});
      setProductSources({});
      setLinkFields([{ id: nextLinkId.current++, value: '' }]);
      setLinkComposerOpen(false);
      setStoryTitle('');
      setStoryCaption('');
      setBusy(false);
      setExtracting(false);
      setAddingLink(false);
      setFormError(null);
      setActiveStep('video');
      setPublishPhase('idle');
      publishLock.current = false;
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
    if (!draft?.ingestId || !draft.products?.length) return;
    setSelectedProducts((prev) => {
      const next: Record<string, boolean> = {};
      const defaultOn = studioDefaultIncludeExtracted(draft);
      for (const product of draft.products) {
        if (!product.id) continue;
        next[product.id] = prev[product.id] !== undefined ? prev[product.id]! : defaultOn;
      }
      return next;
    });
  }, [draft, draft?.ingestId, draft?.products, draft?.extractionStatus, draft?.extractionSource]);

  useEffect(() => {
    if (!draft?.ingestId) return;
    setStoryTitle((prev) => prev || draft.videoTitle || selectedVideo?.title || '');
  }, [draft?.ingestId, draft?.videoTitle, selectedVideo?.title]);

  useEffect(() => {
    if (!draft?.ingestId) return;
    let cancelled = false;
    const tick = () => {
      void loadOrResumeIngestDraft(draft.ingestId)
        .then((next) => {
          if (!cancelled && next) {
            setDraft(next);
            if (next.thumbnail || next.videoTitle) {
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
    if (!ingestEditorShowsProcessing(draft)) {
      return () => {
        cancelled = true;
      };
    }
    const interval = setInterval(tick, INGEST_ASYNC_POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [draft?.ingestId, draft?.status, draft?.extractionPending, draft?.products.length]);

  const selectStep = useCallback(
    (step: StudioStepId) => {
      if (!studioStepUnlocked(step, { hasVideo, hasProducts })) return;
      configureStudioStageAnimation(reduceMotion);
      Keyboard.dismiss();
      setActiveStep(step);
    },
    [hasProducts, hasVideo, reduceMotion],
  );

  const applyVideo = (video: SelectedVideo) => {
    setFormError(null);
    setSelectedVideo(video);
    setDraft(undefined);
    setSelectedProducts({});
    setProductSources({});
    setLinkComposerOpen(false);
    setStoryTitle(video.title ?? '');
    configureStudioStageAnimation(reduceMotion);
    Keyboard.dismiss();
    setActiveStep('products');
  };

  useEffect(() => {
    if (!hasProducts || !canPublish) return;
    configureStudioStageAnimation(reduceMotion);
    setActiveStep('publish');
  }, [canPublish, hasProducts, reduceMotion]);

  const tagNewProducts = (products: DraftProduct[], source: StudioProductSource) => {
    setProductSources((prev) => {
      const next = { ...prev };
      for (const product of products) {
        if (product.id && next[product.id] === undefined) next[product.id] = source;
      }
      return next;
    });
  };

  const onFindWithAi = async () => {
    setFormError(null);
    if (!isActiveCreator) {
      setFormError(CREATE_COPY.creatorRequiredBody);
      return;
    }
    const url = selectedVideo?.sourceUrl.trim();
    if (!url || !isSupportedVideoUrl(url)) {
      setFormError(CREATE_COPY.unsupportedUrlBody);
      return;
    }
    setExtracting(true);
    try {
      const res = await submitIngestUrl(url, {
        videoTitle: (storyTitle.trim() || selectedVideo?.title)?.slice(0, 200),
        productAcquisition: 'automatic',
      });
      if (!res.ingestId) {
        setFormError(CREATE_COPY.startFailedBody);
        return;
      }
      const hydrated = await loadOrResumeIngestDraft(res.ingestId);
      const next = hydrated ?? res.draft;
      if (next) {
        setDraft(next);
        tagNewProducts(next.products, 'ai');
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
      refreshResumeList();
    } catch (e) {
      const msg = (e as Error).message ?? CREATE_COPY.startFailedBody;
      if (/Creator status ACTIVE required/i.test(msg)) {
        refreshMe();
        setFormError(CREATE_COPY.creatorRequiredSetupBody);
      } else {
        setFormError(normalizeIngestError(e) || CREATE_COPY.startFailedBody);
      }
    } finally {
      setExtracting(false);
    }
  };

  const onAddProductLink = async () => {
    if (addLinksLock.current || addingLink || busy || extracting || processing) return;
    setFormError(null);
    const links = collectStudioProductLinks(linkFields);
    if (!links.valid) {
      setFormError(CREATE_COPY.productLinksCheck);
      return;
    }
    const videoUrl = selectedVideo?.sourceUrl.trim();
    if (!videoUrl) return;
    addLinksLock.current = true;
    setAddingLink(true);
    try {
      if (draft?.ingestId) {
        const res = await appendManualProductsToIngest(draft.ingestId, links.urls);
        if (res.draft) {
          setDraft(res.draft);
          tagNewProducts(res.draft.products, 'link');
        }
        const partial = createPartialProductLinksMessage(res.failedProductUrls ?? []);
        if (partial) setFormError(partial);
      } else {
        const res = await submitManualProductLinks(videoUrl, links.urls, {
          videoTitle: (storyTitle.trim() || selectedVideo?.title)?.slice(0, 200),
        });
        if (!res.ingestId || !res.draft) {
          setFormError(CREATE_COPY.manualSaveFailedInline);
          return;
        }
        setDraft(res.draft);
        tagNewProducts(res.draft.products, 'link');
        const partial = createPartialProductLinksMessage(res.failedProductUrls ?? []);
        if (partial) setFormError(partial);
      }
      setLinkFields([{ id: nextLinkId.current++, value: '' }]);
      refreshResumeList();
    } catch (e) {
      setFormError(normalizeIngestError(e) || CREATE_COPY.manualSaveFailedInline);
    } finally {
      addLinksLock.current = false;
      setAddingLink(false);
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
            void rejectIngestRequest(current.ingestId, current).then((result) => {
              if (!result.ok) { setFormError(result.error ?? 'Could not discard this draft. Please retry.'); return; }
              removeCurationDraft(current.ingestId);
              abandonCreateFlow();
            }).catch((e) => setFormError(normalizeIngestError(e))).finally(() => setBusy(false));
            return;
          }
          abandonCreateFlow();
        },
      },
    ]);
  };

  const publishSummary = buildPublishConfirmSummary({
    title: storyTitle || draft?.videoTitle,
    productCount: includedProducts.length,
    thumbnailUrl: draft?.thumbnail,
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
    const ids = draft.products.filter((p) => p.id && selectedProducts[p.id]).map((p) => p.id);
    publishLock.current = true;
    const owner = user?.id, epoch = publishEpoch.current;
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
        videoTitle: title || draft.videoTitle,
      });
      if (!current()) return;
      if (!res.ok) {
        setPublishPhase('idle');
        setFormError(res.error ?? CREATE_COPY.publishFailedInline);
        return;
      }
      removeCurationDraft(draft.ingestId);
      setResumeDrafts((rows) => rows.filter((row) => row.id !== draft.ingestId));
      setDraft(undefined);
      requestFeedReload();
      setPublishedCollectionId(resolvePublishSuccessCollectionId(res.collectionId));
      setPublishedTitle(title || draft.videoTitle || 'Untitled Collection');
      setPublishedProductCount(ids.length);
      setPublishedCoverUrl(draft.thumbnail ?? null);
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
  const resumeDraft = (row: UserDraftIngestSummary) =>
    router.push(`/(tabs)/create/review?ingestId=${encodeURIComponent(row.id)}`);
  const visibleDrafts = draftGroups.flatMap((group) => group.rows);
  const resumableDraft = visibleDrafts.find((row) => row.id === draft?.ingestId) ?? (visibleDrafts.length === 1 ? visibleDrafts[0] : undefined);
  const stageTitle = { video: 'Start with a video', products: 'Add products', publish: 'Review & publish' };
  const stageBody = {
    video: 'Choose a Reel or Short for your shoppable collection.',
    products: 'Find items in your video or add links you already have.',
    publish: 'Check what shoppers will see before you publish.',
  };
  const stepReady = activeStep === 'video' ? hasVideo : activeStep === 'products' ? hasProducts : canPublish;
  const hint =
    activeStep === 'video'
      ? hasVideo
        ? 'Video selected'
        : 'A video unlocks Products'
      : activeStep === 'products'
        ? hasProducts
          ? studioProductsSummaryLabel(includedProducts.length)
          : (processing || extracting || addingLink) ? 'Continue when products are ready' : 'Add a product to unlock Publish'
        : canPublish
          ? 'Ready to publish'
          : CREATE_COPY.editorPublishResolvingBody;
  const draftsShortcut = () => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="My drafts"
      onPress={() => {
        Keyboard.dismiss();
        refreshResumeList();
        setShowDrafts(true);
      }}
      style={[styles.draftShortcut, { gap: tokens.space.xs }]}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.space.xxs,
        borderRadius: tokens.radius.pill, paddingVertical: tokens.space.xs, paddingHorizontal: tokens.space.sm,
        backgroundColor: accent.tint }}>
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
            <StudioIntro step={activeStep} title={stageTitle[activeStep]} body={stageBody[activeStep]} />
            {activeStep === 'video' && (
              <>
                {!selectedVideo && (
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
                          accessibilityLabel={CREATE_COPY.pasteUrlTitle}
                          placeholder={CREATE_COPY.pasteUrlTitle}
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
                        body={`${urlFieldError} ${CREATE_COPY.urlExamplesHint}`}
                      />
                    ) : null}
                  </>
                )}
                {selectedVideo ? (
                  <View
                    style={[
                      styles.previewRow,
                      raisedCardChrome(tokens),
                      { gap: tokens.space.sm, padding: tokens.space.sm },
                    ]}
                  >
                    <CreatorThumbnail uri={selectedVideo.thumbnail} />
                    <View style={{ flex: 1, gap: tokens.space.xxs }}>
                      <Text style={typeStyle(tokens, 'tilePrice')}>{CREATE_COPY.videoSelectedBadge}</Text>
                      <Text numberOfLines={2} style={[typeStyle(tokens, 'tileTitle')]}>
                        {selectedVideo.title || selectedVideo.sourceUrl}
                      </Text>
                      <Text
                        style={[
                          typeStyle(tokens, 'tileMeta'),
                          { fontSize: tokens.fontSize.caption, lineHeight: tokens.lineHeight.caption },
                        ]}
                      >
                        {studioPlatformLabel(selectedVideo.platform)}
                      </Text>
                    </View>
                    <Pressable
                      onPress={() => {
                        configureStudioStageAnimation(reduceMotion);
                        setSelectedVideo(null);
                        setDraft(undefined);
                        setSelectedProducts({});
                        setProductSources({});
                        setLinkComposerOpen(false);
                        setFormError(null);
                        setActiveStep('video');
                      }}
                      accessibilityRole="button"
                      accessibilityLabel={CREATE_COPY.changeVideo}
                      style={[styles.rowAction, { borderLeftColor: tokens.color.divider }]}
                    >
                      <Text style={[typeStyle(tokens, 'link'), { color: tokens.color.primary }]}>
                        {CREATE_COPY.changeVideo}
                      </Text>
                    </Pressable>
                  </View>
                ) : null}

                <SectionHeader title={CREATE_COPY.libraryStepTitle} />
                <CreateStudioLibraryPicker
                  appearance="studio"
                  selectedUrl={selectedVideo?.sourceUrl}
                  onSelect={applyVideo}
                />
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
                {(addingLink || (extracting && !processing)) && (
                  <View
                    accessibilityLiveRegion="polite"
                    style={[styles.previewRow, { padding: tokens.space.sm }]}
                  >
                    <ActivityIndicator color={tokens.color.primary} />
                    <Text style={typeStyle(tokens, 'body')}>{addingLink ? 'Adding products from your links…' : 'Starting product discovery…'}</Text>
                  </View>
                )}
                {draft?.status === 'failed' && (
                  <CreateInlineNotice
                    tone="error"
                    title="Couldn’t find products"
                    body={draft.errorMessage || 'Try again or add product links below.'}
                  />
                )}
                {hasProducts && (
                  <Text style={typeStyle(tokens, 'sectionTitle')}>
                    {studioProductsSummaryLabel(includedProducts.length)}
                  </Text>
                )}
                {includedProducts.length > 0 ? (
                  <View style={{ gap: tokens.space.sm }}>
                    {includedProducts.map((product) => (
                      <View
                        key={product.id}
                        style={[styles.previewRow, raisedCardChrome(tokens), { padding: tokens.space.sm }]}
                      >
                        <CreatorThumbnail uri={product.image} product />
                        <View style={{ flex: 1, gap: tokens.space.xxs }}>
                          <Text numberOfLines={2} style={[typeStyle(tokens, 'tileTitle')]}>
                            {product.name}
                          </Text>
                          <Text style={typeStyle(tokens, 'tileMeta')}>
                            {studioProductSourceLabel(productSources[product.id])}
                          </Text>
                        </View>
                        <Pressable
                          onPress={() => setSelectedProducts((prev) => ({ ...prev, [product.id]: false }))}
                          accessibilityRole="button"
                          accessibilityLabel={CREATE_COPY.libraryRemoveProduct}
                          style={styles.productAction}
                        >
                          <Text style={[typeStyle(tokens, 'link'), { color: tokens.color.textMuted }]}>
                            {CREATE_COPY.libraryRemoveProduct}
                          </Text>
                        </Pressable>
                      </View>
                    ))}
                  </View>
                ) : draft?.status !== 'failed' &&
                  studioShowsNoProductsFound({
                    hasDraft: Boolean(draft),
                    processing,
                    extracting,
                    extractedCount: extractedProducts.length,
                  }) ? (
                  <EmptyState
                    icon="cube-outline"
                    title={CREATE_COPY.editorNoProductsTitle}
                    body={CREATE_COPY.editorNoProductsBody}
                  />
                ) : null}

                <ActionChoiceRow
                  appearance="tinted"
                  icon="sparkles-outline"
                  title={CREATE_COPY.productSourceAiTitle}
                  body={CREATE_COPY.productSourceAiBody}
                  onPress={() => void onFindWithAi()}
                  pending={extracting}
                  selected={extracting}
                  disabled={extracting || addingLink || processing}
                />
                <ActionChoiceRow
                  appearance="studio"
                  icon="link-outline"
                  title={CREATE_COPY.productSourceLinkTitle}
                  body={CREATE_COPY.productSourceLinkBody}
                  onPress={() => setLinkComposerOpen((open) => !open)}
                  selected={linkComposerOpen}
                  disabled={extracting || addingLink || processing}
                />
                {linkComposerOpen ? (
                  <CreateProductLinks
                    fields={linkFields}
                    pending={addingLink}
                    disabled={busy || extracting || processing}
                    onChange={(id, value) =>
                      setLinkFields((fields) =>
                        fields.map((field) => (field.id === id ? { ...field, value } : field)),
                      )
                    }
                    onAdd={() => {
                      const id = nextLinkId.current++;
                      setLinkFields((fields) =>
                        fields.length < MAX_STUDIO_PRODUCT_LINKS ? [...fields, { id, value: '' }] : fields,
                      );
                    }}
                    onRemove={(id) =>
                      setLinkFields((fields) =>
                        fields.length > 1 ? fields.filter((field) => field.id !== id) : fields,
                      )
                    }
                    onSubmit={() => void onAddProductLink()}
                  />
                ) : null}

                <ActionChoiceRow
                  appearance="studio"
                  icon="cube-outline"
                  title={CREATE_COPY.productSourceInventoryTitle}
                  body={CREATE_COPY.productSourceInventoryBody}
                  badge={CREATE_COPY.productSourceInventorySoon}
                  locked
                />
              </>
            )}
            {activeStep === 'publish' && (
              <>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Preview collection"
                  onPress={() => setPreviewOpen(true)}
                  style={[
                    styles.previewRow,
                    raisedCardChrome(tokens),
                    { alignItems: 'flex-start', padding: tokens.space.sm },
                  ]}
                >
                  {selectedVideo?.thumbnail ? (
                    <Image
                      source={{ uri: selectedVideo.thumbnail }}
                      style={styles.publishThumb}
                      contentFit="cover"
                    />
                  ) : (
                    <View
                      style={[
                        styles.publishThumb,
                        styles.thumbPlaceholder,
                        { backgroundColor: tokens.color.surfaceSubtle },
                      ]}
                    >
                      <Ionicons name="videocam-outline" size={ICON.navigation} color={tokens.color.textMuted} />
                    </View>
                  )}
                  <View style={{ flex: 1, gap: tokens.space.xs }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.space.xxs }}>
                      <Ionicons name="eye-outline" size={ICON.compact} color={accent.ink} />
                      <Text style={[typeStyle(tokens, 'tileTitle'), { flexShrink: 1, color: accent.ink }]}>{CREATE_COPY.collectionPreviewLabel}</Text>
                    </View>
                    <Text numberOfLines={2} style={[typeStyle(tokens, 'tileTitle')]}>
                      {storyTitle || selectedVideo?.title || selectedVideo?.sourceUrl}
                    </Text>
                    <Text style={typeStyle(tokens, 'caption')}>
                      {studioProductsSummaryLabel(includedProducts.length)} ·{' '}
                      {studioPlatformLabel(selectedVideo?.platform)}
                    </Text>
                    <View style={styles.previewThumbs}>
                      {includedProducts
                        .slice(0, 4)
                        .map((product) =>
                          product.image ? (
                            <Image
                              key={product.id}
                              source={{ uri: product.image }}
                              style={styles.miniThumb}
                              contentFit="cover"
                            />
                          ) : (
                            <View
                              key={product.id}
                              style={[styles.miniThumb, { backgroundColor: tokens.color.canvasEnd }]}
                            />
                          ),
                        )}
                    </View>
                  </View>
                </Pressable>

                <Text style={typeStyle(tokens, 'body')}>{CREATE_COPY.editorStoryTitleLabel}</Text>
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
                    onChangeText={setStoryTitle}
                    accessibilityLabel={CREATE_COPY.editorStoryTitleLabel}
                    placeholder={CREATE_COPY.editorStoryTitlePlaceholder}
                    placeholderTextColor={titleField.placeholderTextColor}
                    autoCapitalize="sentences"
                    maxLength={200}
                    style={[
                      styles.fieldInput,
                      {
                        color: titleField.color,
                        fontFamily: tokens.fontFamily.regular,
                        fontSize: tokens.fontSize.body,
                        lineHeight: tokens.lineHeight.body,
                      },
                    ]}
                  />
                </View>
                <Text style={typeStyle(tokens, 'body')}>{CREATE_COPY.studioDescriptionLabel}</Text>
                <Text style={typeStyle(tokens, 'caption')}>Shown in this preview only.</Text>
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

                <ActionButton
                  label={CREATE_COPY.discardCollection}
                  variant="quiet"
                  disabled={busy}
                  onPress={onDiscard}
                />
              </>
            )}
            {activeStep !== 'video' && formError && (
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
                label={hasVideo ? CREATE_COPY.continueToProducts : CREATE_COPY.usePastedUrl}
                disabled={!hasVideo && !pasteValid}
                onPress={() =>
                  hasVideo
                    ? selectStep('products')
                    : applyVideo({
                        sourceUrl: pasteUrl.trim(),
                        platform: detectPlatform(pasteUrl.trim()) ?? undefined,
                      })
                }
              />
            ) : activeStep === 'products' ? (
              <ActionButton
                label={CREATE_COPY.continueToPublish}
                variant="filled"
                disabled={!hasProducts}
                onPress={() => selectStep('publish')}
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
      {previewOpen && (
        <FormSheet title="Collection preview" onClose={() => setPreviewOpen(false)}>
          {selectedVideo?.thumbnail && (
            <Image source={{ uri: selectedVideo.thumbnail }} style={styles.publishThumb} contentFit="cover" />
          )}
          <Text style={typeStyle(tokens, 'sectionTitle')}>
            {storyTitle || selectedVideo?.title || selectedVideo?.sourceUrl}
          </Text>
          <Text style={typeStyle(tokens, 'caption')}>
            {studioPlatformLabel(selectedVideo?.platform)} ·{' '}
            {studioProductsSummaryLabel(includedProducts.length)}
          </Text>
          {!!storyCaption && <Text style={typeStyle(tokens, 'body')}>{storyCaption}</Text>}
          {includedProducts.map((product) => (
            <Text key={product.id} style={typeStyle(tokens, 'body')}>
              {product.name}
            </Text>
          ))}
          <ActionButton label="Done" variant="quiet" onPress={() => setPreviewOpen(false)} />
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
        title={publishedTitle}
        productCountLabel={publishProductCountLabel(publishedProductCount)}
        canViewCollection={Boolean(publishedCollectionId)}
        onViewFeed={() => { completeCreateFlow(); exitCreateFlowAfterSuccess(router); }}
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
  publishThumb: { width: 88, height: 104, borderRadius: tokens.radius.md },
  miniThumb: { width: 36, height: 36, borderRadius: tokens.radius.sm },
  thumbPlaceholder: { alignItems: 'center', justifyContent: 'center' },
  rowAction: { maxWidth: '32%', minHeight: 44, justifyContent: 'center', borderLeftWidth: StyleSheet.hairlineWidth, paddingLeft: tokens.space.sm },
  productAction: { maxWidth: '32%', minHeight: 44, justifyContent: 'center', paddingHorizontal: tokens.space.xxs },
  previewThumbs: { flexDirection: 'row', flexWrap: 'wrap', gap: tokens.space.xs },
  draftRow: { flexDirection: 'row', alignItems: 'center', gap: tokens.space.sm },
}); }
