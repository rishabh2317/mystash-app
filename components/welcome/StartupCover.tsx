import { useNavigationContainerRef } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type PropsWithChildren } from 'react';
import { StyleSheet, View } from 'react-native';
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
  const [visible, setVisible] = useState(true);
  const [laidOut, setLaidOut] = useState(false);
  const [artReady, setArtReady] = useState(false);
  const nativeHidden = useRef(false);

  const onLayout = useCallback(() => {
    setLaidOut(true);
    if (!nativeHidden.current) {
      nativeHidden.current = true;
      void SplashScreen.hideAsync().catch(() => {});
    }
  }, []);
  const onArtReady = useCallback(() => setArtReady(true), []);
  const finish = useCallback(() => setVisible(false), []);
  const progress = [fontsReady, !loading, navigationReady, phase !== 'checking', laidOut && artReady]
    .filter(Boolean).length / 5;

  return <View style={styles.root}>
    <View style={styles.root} accessibilityElementsHidden={visible}
      importantForAccessibility={visible ? 'no-hide-descendants' : 'auto'}>{fontsReady ? children : null}</View>
    {visible && <View style={StyleSheet.absoluteFill} onLayout={onLayout} accessibilityViewIsModal>
      <SpaceSplash progress={progress} showWordmark={fontsReady} onArtReady={onArtReady} onReady={finish}/>
    </View>}
  </View>;
}

const styles = StyleSheet.create({root:{flex:1}});
