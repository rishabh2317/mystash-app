import { useNavigationContainerRef } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type PropsWithChildren } from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import * as SplashScreen from 'expo-splash-screen';
import { useAuth } from '@/contexts/AuthContext';
import { useFirstLaunch } from './FirstLaunch';
import { SpaceSplash } from './Scenes';

export function StartupCover({ fontsReady, children }: PropsWithChildren<{ fontsReady: boolean }>) {
  const { loading } = useAuth();
  const { phase } = useFirstLaunch();
  const navigation = useNavigationContainerRef();
  const [navigationReady, setNavigationReady] = useState(() => navigation.isReady());
  useEffect(() => {
    const unsubscribe = navigation.addListener('ready', () => setNavigationReady(true));
    if (navigation.isReady()) setNavigationReady(true);
    return unsubscribe;
  }, [navigation]);
  const [launch, setLaunch] = useState(0);
  const [completed, setCompleted] = useState(-1);
  const [laidOut, setLaidOut] = useState(-1);
  const [artReady, setArtReady] = useState(-1);
  const nativeHidden = useRef(false);

  useEffect(() => {
    let wasBackgrounded = AppState.currentState === 'background';
    const sub = AppState.addEventListener('change', state => {
      if (state === 'background') wasBackgrounded = true;
      if (state === 'active' && wasBackgrounded) {
        wasBackgrounded = false;
        setLaunch(previous => previous + 1);
      }
    });
    return () => sub.remove();
  }, []);

  const onLayout = useCallback(() => {
    setLaidOut(launch);
    if (!nativeHidden.current) {
      nativeHidden.current = true;
      void SplashScreen.hideAsync().catch(() => {});
    }
  }, [launch]);
  const onArtReady = useCallback(() => setArtReady(launch), [launch]);
  const finish = useCallback(() => setCompleted(launch), [launch]);
  const visible = completed !== launch;
  const progress = [fontsReady, !loading, navigationReady, phase !== 'checking', laidOut === launch && artReady === launch]
    .filter(Boolean).length / 5;

  return <View style={styles.root}>
    <View style={styles.root} accessibilityElementsHidden={visible}
      importantForAccessibility={visible ? 'no-hide-descendants' : 'auto'}>{fontsReady ? children : null}</View>
    {visible && <View key={launch} style={StyleSheet.absoluteFill} onLayout={onLayout} accessibilityViewIsModal>
      <SpaceSplash progress={progress} showWordmark={fontsReady} onArtReady={onArtReady} onReady={finish}/>
    </View>}
  </View>;
}

const styles = StyleSheet.create({root:{flex:1}});
