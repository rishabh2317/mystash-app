import { MIN_TOUCH_TARGET } from '@/src/ui/feedA11y';
import React, {useSyncExternalStore} from 'react';
import {Modal, Platform, Pressable, ScrollView, StyleSheet, View} from 'react-native';
import {FullWindowOverlay} from 'react-native-screens';
import {Text} from '@/components/ui/Text';
import {useThemeMode} from '@/contexts/ThemeContext';
import {typeStyle} from '@/src/theme/typography';
import {appAlerts} from '@/src/ui/appAlert';

export function AppAlertHost() {
  const dialog = useSyncExternalStore(appAlerts.subscribe, appAlerts.current, appAlerts.current);
  const {tokens} = useThemeMode();
  if (!dialog) return null;
  const dismiss = () => {
    if (dialog.options?.cancelable) appAlerts.finish(dialog, dialog.options.onDismiss);
  };
  const panel = <View accessibilityViewIsModal style={{flex:1, justifyContent:'center', alignItems:'center',
    padding:tokens.space.lg, backgroundColor:tokens.overlay.scrim}}>
    <Pressable accessible={false} importantForAccessibility="no" style={StyleSheet.absoluteFill} onPress={dismiss}/>
    <ScrollView keyboardShouldPersistTaps="handled" bounces={false} style={{flexGrow:0, width:'100%', maxWidth:380,
      maxHeight:'85%', borderRadius:tokens.radius.lg, backgroundColor:tokens.color.canvas}}
      contentContainerStyle={{padding:tokens.space.lg,gap:tokens.space.sm}}>
      <Text accessibilityRole="header" style={typeStyle(tokens,'sectionTitle')}>{dialog.title}</Text>
      {dialog.message ? <Text style={typeStyle(tokens,'bodyMuted')}>{dialog.message}</Text> : null}
      <View style={{marginTop:tokens.space.sm,gap:tokens.space.xs}}>
        {dialog.buttons.map((button,index) => {
          const cancel = button.style === 'cancel', destructive = button.style === 'destructive';
          const primary = !cancel && index === dialog.buttons.length-1;
          return <Pressable key={index} accessibilityRole="button" onPress={()=>appAlerts.finish(dialog,button.onPress)}
            style={({pressed})=>({minHeight: MIN_TOUCH_TARGET,justifyContent:'center',alignItems:'center',padding:tokens.space.xs,
              borderRadius:tokens.radius.md, opacity:pressed?tokens.motion.pressOpacity:1,
              backgroundColor:primary&&!destructive?tokens.color.primaryFill:tokens.color.surfaceSubtle})}>
            <Text style={[typeStyle(tokens,'cta'),{textAlign:'center',color:destructive?tokens.color.danger:primary?tokens.color.onPrimary:tokens.color.text}]}>{button.text}</Text>
          </Pressable>;
        })}
      </View>
    </ScrollView>
  </View>;
  return Platform.OS === 'ios' ? <FullWindowOverlay unstable_accessibilityContainerViewIsModal>{panel}</FullWindowOverlay>
    : <Modal visible transparent statusBarTranslucent animationType="fade" onRequestClose={dismiss}>{panel}</Modal>;
}
