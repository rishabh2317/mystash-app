import React,{useState} from 'react';
import {Modal,Pressable,ScrollView,View} from 'react-native';
import {Text} from '@/components/ui/Text';
import {AnalyticsPrivacyControls} from '@/src/analytics/PrivacyControls';
import {useThemeMode, ThemeModeProvider} from '@/contexts/ThemeContext';
import {AnalyticsHost} from '@/src/analytics/AnalyticsHost';
import { Stack } from 'expo-router';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useFonts, Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold, Inter_800ExtraBold } from '@expo-google-fonts/inter';
import { AuthProvider } from '@/contexts/AuthContext';
function Privacy(){const [open,setOpen]=useState(false),{tokens}=useThemeMode();return <><Pressable accessibilityRole="button" onPress={()=>setOpen(true)} style={{padding:12,backgroundColor:'#efeee7'}}><Text style={{color:'#6f7468',fontSize:12}}>Usage data preferences</Text></Pressable><Modal visible={open} onRequestClose={()=>setOpen(false)}><View style={{flex:1,backgroundColor:tokens.color.canvas,padding:20}}><ScrollView><AnalyticsPrivacyControls/></ScrollView><Pressable accessibilityRole="button" onPress={()=>setOpen(false)}><Text style={{color:tokens.color.text}}>Close</Text></Pressable></View></Modal></>;}
export default function Layout() {
  const [ready] = useFonts({ Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold, Inter_800ExtraBold });
  if (!ready) return null;
  return <SafeAreaProvider><ThemeModeProvider initialMode="titanium"><AuthProvider>{process.env.EXPO_PUBLIC_PUBLIC_STASH_PROOF!=='true'?<AnalyticsHost/>:null}<Stack screenOptions={{ headerShown: false }} />{process.env.EXPO_PUBLIC_PUBLIC_STASH_PROOF!=='true'?<Privacy/>:null}</AuthProvider></ThemeModeProvider></SafeAreaProvider>;
}
