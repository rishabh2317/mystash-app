import React, { useEffect, useState } from 'react';
import { BackHandler, Text as DisplayText, Platform, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Text } from '@/components/ui/Text';
import { useThemeMode } from '@/contexts/ThemeContext';
import { typeStyle } from '@/src/theme/typography';
import { FindScene, StashScene, WatchScene, Wordmark } from './Scenes';

const pages = [
  {title:'Find what caught your eye.', body:'Share to Mystash and keep scrolling.\nAI looks for products and places.', scene:FindScene, description:'A sample One8 shoe Reel is shared to Mystash, then the identified Cover Drive 18 Pro shoe appears.', light:'#F8F5FD', dark:'#191523'},
  {title:'Keep it in your Stash.', body:'Find saves results here automatically.\nIt starts private. Share items you choose.', scene:StashScene, description:'A saved shoe opens three sample buying options. Flipkart has the lowest sample price at 6,499 rupees.', light:'#F2F6F0', dark:'#151C18'},
  {title:'Discover through creators.', body:'Watch creator posts and explore the products they feature.', scene:WatchScene, description:'A creator shows a laptop. Shop this post reveals three featured products.', light:'#F8F4EE', dark:'#211C19'},
] as const;
export type WelcomeDestination = 'find' | 'watch' | 'link' | 'photo';

export function Welcome({onFinish}: {onFinish(destination:WelcomeDestination):void}) {
  const {tokens,isLight}=useThemeMode();
  const {width,height}=useWindowDimensions();
  const [page,setPage]=useState(0);
  const back = () => setPage(Math.max(0, page - 1));
  const finish = () => onFinish('find');
  const next = () => page === pages.length - 1 ? finish() : setPage(page + 1);
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (page === 0) return false;
      setPage(page - 1);
      return true;
    });
    return () => sub.remove();
  }, [page]);
  const item=pages[page], Scene=item.scene;
  const size=Math.min(width-64,410,Math.max(220,height*0.48));
  return <View style={styles.flex}>
    <SafeAreaView style={[styles.flex,{backgroundColor:isLight?item.light:item.dark}]}>
      <ScrollView key={page} contentContainerStyle={styles.viewport}>
        <View style={styles.column}>
          <Wordmark color={tokens.color.text}/>
          <View style={styles.progress} accessible accessibilityLabel={`Page ${page+1} of 3`}>
            {pages.map((p,i)=><View key={p.title} style={{width:28,height:4,borderRadius:3,backgroundColor:i===page?(isLight?'#724DA6':'#C5A9EE'):tokens.color.border}}/>)}
          </View>
          <View style={styles.content}>
            <View accessible accessibilityRole="image" accessibilityLabel={item.description}>
              <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants"><Scene size={size}/></View>
            </View>
            <DisplayText accessibilityRole="header" accessibilityLiveRegion="polite" style={[styles.headline,{color:tokens.color.text}]}>{item.title}</DisplayText>
            <Text style={typeStyle(tokens,'bodyMuted')}>{item.body}</Text>
          </View>
          <Text style={[typeStyle(tokens,'caption'),styles.hint]}>{page === 2 ? 'Tap right to start using Find' : 'Tap right to continue · Hold to skip'}</Text>
        </View>
        <View style={[StyleSheet.absoluteFill,styles.zones]} pointerEvents="box-none">
          <Pressable style={styles.flex} accessible={page > 0} accessibilityRole="button" accessibilityLabel="Previous page" onPress={back} onLongPress={finish}/>
          <Pressable style={styles.flex} accessibilityRole="button" accessibilityLabel={page === 2 ? 'Start a Find' : 'Next page'} accessibilityHint="Long press to skip the tour" accessibilityActions={[{name:'skip',label:'Skip tour'}]} onAccessibilityAction={e=>{if(e.nativeEvent.actionName==='skip')finish();}} onPress={next} onLongPress={finish}/>
        </View>
      </ScrollView>
    </SafeAreaView>
  </View>;
}
const styles=StyleSheet.create({
  flex:{flex:1},viewport:{flexGrow:1},column:{flexGrow:1,width:'100%',maxWidth:540,alignSelf:'center',paddingHorizontal:32,paddingVertical:16},
  progress:{flexDirection:'row',gap:5,marginTop:12},content:{flexGrow:1,justifyContent:'center',paddingVertical:16,gap:12},
  headline:{fontFamily:Platform.select({ios:'Georgia',android:'serif',default:'Georgia, serif'}),fontSize:38,lineHeight:43,letterSpacing:-1.1,marginTop:10},
  zones:{flexDirection:'row'},hint:{textAlign:'center'},
});
