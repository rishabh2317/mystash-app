import { chooseFindVersion } from '@/src/services/findVersion';
import { FindVersionMenu } from './FindVersionMenu';
import { MEDIA } from '@/src/theme/palettes';
import { MIN_TOUCH_TARGET } from '@/src/ui/feedA11y';
import { FindTokenButton } from './FindTokenButton';
import React, { useEffect, useRef, useState } from 'react';
import { Modal, Platform, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { StatusBar } from 'expo-status-bar';
import { Text } from '@/components/ui/Text';
import { HeaderGlow } from '@/components/chrome/HeaderGlow';
import { FIND_HEADER, FIND_PRISM } from '@/src/theme/tokens';
import { typeStyle } from '@/src/theme/typography';
import { useFocusEffect, useIsFocused } from '@react-navigation/native';
import { useFindTabAction } from './FindTabActions';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { TopBar } from '@/components/chrome/TopBar';
import { FindCaptureActions } from '@/components/find/FindCaptureActions';
import { FindDashboard } from '@/components/find/FindDashboard';
import { FindNotificationButton } from '@/components/find/FindNotificationButton';
import { useAuth } from '@/contexts/AuthContext';
import { useThemeMode } from '@/contexts/ThemeContext';
import { useFindHistory } from '@/src/hooks/useFindHistory';
import { useFindActivity } from '@/src/hooks/useFindActivity';
import { FIND_ROUTES, findDetailPath, type FindViewFilter } from '@/src/ui/find';
import {useFindImageCapture} from '@/src/hooks/useFindImageCapture';
import {ImageCaptureFeedback} from '@/components/find/ImageCaptureFeedback';
import {FindPasteSheet} from '@/components/find/FindPasteSheet';
import {useFindCapture} from '@/src/hooks/useFindCapture';
import {observeFind} from '@/src/analytics/findMeasurement';
import {useAppToast} from '@/src/ui/useAppToast';
import {findApi} from '@/src/services/findApi';
import type { FindSourceFilter } from '@/src/services/findClient';
export function FindScreen({ historyPage = false }: { historyPage?: boolean }) {
  const router = useRouter(), { tokens } = useThemeMode(), { user, loading } = useAuth();
  const { height: windowHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();
  const params = useLocalSearchParams<{ filter?: string }>();
  const filter: FindViewFilter = params.filter === 'completed' || params.filter === 'processing' || params.filter === 'attention' ? params.filter : 'all';
  const [sourceSelection,setSourceSelection]=useState<{owner:string|null;source:FindSourceFilter}>({owner:null,source:'all'});
  const source=sourceSelection.owner===user?.id?sourceSelection.source:'all';
  const activityReader = useFindActivity(historyPage ? null : user?.id ?? null);
  const history = useFindHistory(filter, {source, enabled: historyPage});
  const activity = activityReader.items;
  const dashboardState = historyPage ? history : {
    ...history, ...activityReader, filter: 'all' as const, source: 'all' as const,
    cursor: null, moreError: null, loadingMore: false,
  };
  const refresh = () => historyPage ? history.refresh() : activityReader.refresh();
  const image=useFindImageCapture();
  const capture=useFindCapture(false);
  const {ack,clearAck,owner:captureOwner}=capture;
  const [pasteOpen,setPasteOpen]=useState(false);
  const {showToast}=useAppToast();
  const [retryState,setRetryState]=useState<{owner:string;id:string;busy:boolean;error:string|null}|null>(null);
  const [actionsOpen, setActionsOpen] = useState(false);
  const tabAction = useFindTabAction();
  const showCaptureActions = React.useCallback(() => setActionsOpen(true), []);
  useFocusEffect(React.useCallback(() => {
    if (historyPage) return;
    tabAction.current = showCaptureActions;
    return () => { tabAction.current = null; };
  }, [tabAction, historyPage, showCaptureActions]));
  const afterDismiss = useRef<(() => void) | null>(null);
  const retryRef=useRef(false);
  const retryGeneration=useRef(0),ownerRef=useRef(user?.id);
  if(ownerRef.current!==user?.id){ownerRef.current=user?.id;retryGeneration.current++;retryRef.current=false;}
  useEffect(()=>{setRetryState(null);retryRef.current=false;},[user?.id]);
  useEffect(()=>{
    if(!pasteOpen || !ack || !user || captureOwner!==user.id) return;
    setPasteOpen(false);clearAck();
    showToast({tone:'info',title:ack.local?'Saved on this device — we’ll send it when connected.':ack.created?'Link received. Finding products and places…':'This link is already in your Finds.'});
    if(!ack.local && filter !== 'processing' && filter !== 'all') router.setParams({filter:'all'});
  },[pasteOpen,ack,captureOwner,clearAck,user,router,filter,showToast]);
  useEffect(()=>{if(image.result?.queued)showToast({tone:'info',title:image.result.submitted?'Image received. Finding products and places…':'Image saved securely. We’ll send it when connected.'});},[image.result,showToast]);
  const openPaste=()=>{setPasteOpen(true);observeFind(user?.id??null,'find.capture_action_chosen',{origin:'url'});};
  const retryActivity=(id:string,kind:'extraction'|'saving')=>{if(!user||retryRef.current)return;retryRef.current=true;const owner=user.id,generation=retryGeneration.current;const current=()=>ownerRef.current===owner&&retryGeneration.current===generation;setRetryState({owner,id,busy:true,error:null});void findApi.retry(id,kind).then(async()=>{if(!current())return;await refresh();if(current())setRetryState(null);}).catch(()=>{if(current())setRetryState({owner,id,busy:false,error:'Couldn’t retry this Find. Please try again.'});}).finally(()=>{if(current())retryRef.current=false;});};
  const captureImage=(origin:'camera'|'gallery')=>{if(!user)router.push({pathname:FIND_ROUTES.signIn,params:{intent:origin==='camera'?'FIND_CAMERA':'FIND_PHOTO'}});else void image.capture(origin);};
  const chooseAction = (action: () => void) => {
    if (actionsOpen) {
      setActionsOpen(false);
      // UIKit must finish dismissing this modal before presenting the picker or paste sheet.
      if (Platform.OS === 'ios') {
        afterDismiss.current = action;
        return;
      }
    }
    action();
  };
  const compactActions = windowHeight < 820;
  const actionRow = <FindCaptureActions compact={compactActions} imagesAvailable={image.supported} busy={image.busy}
    onPaste={() => chooseAction(openPaste)} onGallery={() => chooseAction(() => captureImage('gallery'))}
    onCamera={() => chooseAction(() => captureImage('camera'))} />;
  return <View style={{ flex: 1, backgroundColor: tokens.color.canvasSoft, paddingLeft: insets.left, paddingRight: insets.right }}>
    {historyPage ? <TopBar mode="page" title="Find history" showBack
      onBack={()=>router.canGoBack()?router.back():router.replace(FIND_ROUTES.home)} /> :
      <LinearGradient colors={FIND_PRISM[tokens.mode].base} start={{x:0,y:0}} end={{x:1,y:0}}
        style={{paddingTop:insets.top + tokens.space.xxs, paddingLeft:tokens.space.screenGutter,
          paddingRight:tokens.space.xs, flexDirection:'row', alignItems:'center', gap:tokens.space.xs}}>
        <HeaderGlow slice="title" />
        {focused && <StatusBar style="light" />}
        <Pressable accessibilityRole="button" accessibilityLabel="Find it."
          accessibilityHint="Shows the paste link, gallery and camera options"
          onPress={showCaptureActions} style={{flex:1, minWidth:0, minHeight: MIN_TOUCH_TARGET, justifyContent:'center'}}>
          <Text numberOfLines={1} adjustsFontSizeToFit style={[typeStyle(tokens,'emptyTitle'),
            {color:FIND_HEADER.text, lineHeight:tokens.lineHeight.headline+tokens.space.xxs}]}>Find it.</Text>
        </Pressable>
        {chooseFindVersion && <FindVersionMenu />}
        {user && <FindTokenButton key={user.id} owner={user.id}/>}
        <FindNotificationButton />
      </LinearGradient>}
    <FindDashboard state={dashboardState} historyPage={historyPage} activity={activity} activityOwner={user?.id??null}
      retryState={retryState?.owner===user?.id?retryState:null} onRetryActivity={retryActivity}
      activityError={null} activityLoading={!historyPage && !activityReader.loaded}
      signedIn={Boolean(user)} authLoading={loading} onFilter={next=>router.setParams({filter:next})}
      onSource={next=>setSourceSelection({owner:user?.id??null,source:next})}
      onStash={()=>router.push('/(tabs)/stash')} onHistory={()=>router.push(FIND_ROUTES.history as Href)} onOpen={id => router.push(findDetailPath(id) as Href)}
      onShowActions={showCaptureActions} onExplore={()=>router.push('/(tabs)/search')}
      onSignIn={() => router.push(FIND_ROUTES.signIn)} onRefresh={() => { void refresh(); }} onLoadMore={() => { void history.loadMore(); }} />
    <View style={{ gap: tokens.space.dockGap, width: '100%', maxWidth: 428, alignSelf: 'center', paddingHorizontal: tokens.space.screenGutter, paddingTop: tokens.space.dockGap, paddingBottom: tokens.space.sm }}>
      <ImageCaptureFeedback result={image.result?.queued ? null : image.result} openSettings={() => void image.openSettings()} />
      <View pointerEvents={actionsOpen ? 'none' : 'auto'} accessibilityElementsHidden={actionsOpen}
        importantForAccessibility={actionsOpen ? 'no-hide-descendants' : 'auto'} style={{ opacity: actionsOpen ? 0 : 1 }}>
        {actionRow}
      </View>
    </View>
    {/* Fade the shadow into the tab canvas within the existing bottom padding. */}
    <LinearGradient pointerEvents="none"
      colors={[`${tokens.color.canvasSoft}00`, `${tokens.color.canvasSoft}00`, tokens.color.canvasSoft]}
      locations={[0, 0.3, 1]}
      style={{position:'absolute', left:0, right:0, bottom:0, height:tokens.space.sm}} />
    <Modal visible={actionsOpen} transparent animationType="none" statusBarTranslucent navigationBarTranslucent
      onRequestClose={() => setActionsOpen(false)} onDismiss={() => {
        const action = afterDismiss.current;
        afterDismiss.current = null;
        action?.();
      }}>
      <View accessibilityViewIsModal onAccessibilityEscape={() => setActionsOpen(false)}
        style={{ flex: 1, justifyContent: 'flex-end', paddingBottom: Math.round(windowHeight * 0.18),
          paddingLeft: insets.left + tokens.space.sm, paddingRight: insets.right + tokens.space.sm,
          paddingTop: insets.top, backgroundColor: MEDIA.actionScrim }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Dismiss capture options"
          onPress={() => setActionsOpen(false)} style={StyleSheet.absoluteFill} />
        <View style={{ width: '100%', maxWidth: 428, alignSelf: 'center',
          marginBottom: insets.bottom, padding: tokens.space.sm, borderRadius: tokens.radius.sheet,
          backgroundColor: tokens.color.canvasSoft }}>
          {actionRow}
        </View>
      </View>
    </Modal>
    <FindPasteSheet visible={pasteOpen} owner={user?.id??null} authLoading={loading} capture={capture} onClose={()=>{if(capture.input.trim()&&!capture.busy)observeFind(user?.id??null,'find.capture_cancelled',{origin:'url'});setPasteOpen(false);}} onSignIn={()=>{setPasteOpen(false);router.push({pathname:FIND_ROUTES.signIn,params:{intent:'FIND_LINK'}});}}/>
  </View>;
}
