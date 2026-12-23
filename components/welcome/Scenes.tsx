import { INTRO, WELCOME_SCENE } from '@/src/theme/artwork';
import { METRICS, IMMERSIVE_TOKENS } from '@/src/theme/tokens';
import React, { useEffect, useRef } from 'react';
import { Animated, Easing, Image, Platform, StyleSheet, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { Text } from '@/components/ui/Text';
import { MerchantBadges } from '@/components/commerce/MerchantBadges';
import { useThemeMode } from '@/contexts/ThemeContext';
import { useReducedMotion } from 'react-native-reanimated';
import { typeStyle } from '@/src/theme/typography';

export const art = {
  orb: require('../../public/home/media/favicon-orb.png'),
  reel: require('./art/reel-hero.webp'), product: require('./art/one8-product.webp'),
  cafe: require('./art/hole-in-the-wall-cafe.webp'),
  watch: require('./art/watch-laptop.webp'),
  shoe: require('./art/discover-shoe.webp'), audio: require('./art/discover-earphones.webp'),
  gadget: require('./art/discover-gadget.webp'),
};

function useClock(duration: number, still: number, loop = false, playbackRate = 1, easing = Easing.linear) {
  const reduced = useReducedMotion();
  const t = useRef(new Animated.Value(reduced ? still : 0)).current;
  useEffect(() => {
    t.setValue(reduced ? still : 0);
    if (reduced) return;
    const timing = Animated.timing(t, {toValue: duration, duration: Math.round(duration / playbackRate), isInteraction:false, easing, useNativeDriver: Platform.OS !== 'web'});
    const animation = loop ? Animated.loop(timing) : timing;
    animation.start();
    return () => animation.stop();
  }, [duration, still, reduced, t, loop, playbackRate, easing]);
  return t;
}
function ramp(t: Animated.Value, inputRange: number[], outputRange: number[]) {
  return t.interpolate({inputRange, outputRange, extrapolate:'clamp'});
}
const full = {width:'100%', height:'100%'} as const;
export const spaceInk = INTRO.space;
const distantStars = [[18, 22], [82, 14], [72, 68], [29, 87]] as const;

export function Wordmark({ color, large = false }: { color: string; large?: boolean }) {
  const {tokens} = useThemeMode();
  return <Text style={{color, fontFamily:tokens.fontFamily.semibold, fontSize:large ? METRICS.fontSize.wordmark : METRICS.fontSize.display, letterSpacing:large ? -1.7 : -0.9}}>mystash</Text>;
}

export function SpaceSplash({progress, showWordmark = true, onArtReady, onReady}: {
  progress:number; showWordmark?:boolean; onArtReady?:()=>void; onReady?:()=>void;
}) {
  const reduced = useReducedMotion();
  const t = useRef(new Animated.Value(reduced ? progress : 0)).current;
  useEffect(() => {
    if (reduced) {
      t.setValue(progress);
      if (progress === 1) onReady?.();
      return;
    }
    // Smooth each real milestone; a pending milestone holds the orb at its current size.
    const transition = Animated.timing(t, {toValue:progress, duration:progress === 1 ? 650 : 320,
      easing:Easing.inOut(Easing.sin), useNativeDriver:Platform.OS !== 'web', isInteraction:false});
    transition.start(({finished}) => {if (finished && progress === 1) onReady?.();});
    return () => transition.stop();
  }, [progress, onReady, reduced, t]);
  return <View accessible accessibilityRole="progressbar" accessibilityLabel="Opening Mystash"
    aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress*100)} style={styles.space}>
    <LinearGradient colors={[spaceInk,INTRO.glow,spaceInk]} style={StyleSheet.absoluteFill}/>
    {distantStars.map(([x,y]) => <View key={x} style={[styles.star,{left:`${x}%`,top:`${y}%`}]}/>)}
    <Animated.View style={{width:116,height:116,borderRadius:58,overflow:'hidden',transform:[
      {scale:reduced ? 1 : ramp(t,[0,1],[0.52,1])},
      {rotate:reduced ? '0deg' : t.interpolate({inputRange:[0,1],outputRange:['-12deg','0deg'],extrapolate:'clamp'})}]}}>
      <Image source={art.orb} onLoadEnd={onArtReady} style={full}/>
      <Animated.View style={[StyleSheet.absoluteFill,{opacity:ramp(t,[0.25,0.45,0.7],[0,0.25,0]),transform:[{translateX:ramp(t,[0.25,0.7],[-58,58])}]}]}>
        <LinearGradient colors={['transparent',INTRO.flare,'transparent']} start={{x:0,y:1}} end={{x:1,y:0}} style={full}/>
      </Animated.View>
    </Animated.View>
    <Animated.View style={{opacity:ramp(t,[0.2,0.85],[0,1])}}>{showWordmark ? <Wordmark color={INTRO.wordmark} large/> : <View style={{height:41}}/>}</Animated.View>
  </View>;
}

export function FindScene({size}: {size:number}) {
  const {tokens}=useThemeMode();
  const scene = WELCOME_SCENE[tokens.mode];
  const t=useClock(10200,7300,true), h=size/1.12;
  const panel=scene.panel;
  const railSize=size*0.091;
  return <View style={[styles.stage,{width:size,height:h,backgroundColor:scene.stage}]}>
    <LinearGradient colors={scene.gradient} style={StyleSheet.absoluteFill}/>
    <View style={[styles.halo,{borderColor:scene.halo}]}/>
    <Animated.View style={[StyleSheet.absoluteFill,{transform:[{translateY:ramp(t,[3250,3800,4490,8700,9690],[0,-h*0.30,-h,-h,0])}]}]}>
      <View style={[styles.reel,{top:'8%'}]}>
        <Image source={art.reel} style={full}/>
        <LinearGradient colors={['transparent',INTRO.scrim]} style={StyleSheet.absoluteFill} start={{x:0.55,y:0}} end={{x:1,y:1}}/>
        <View style={styles.rail}>{(['heart-outline','bookmark-outline','paper-plane-outline'] as const).map((name,i)=>
          <Animated.View key={name} style={{width:railSize,height:railSize,alignItems:'center',justifyContent:'center',borderRadius:railSize/2,
            backgroundColor:i===2?INTRO.selected:'transparent',transform:[{scale:i===2?ramp(t,[550,960,1240],[1,1.13,1]):1}]}}>
            <Ionicons name={name} color={i===2?INTRO.ink:IMMERSIVE_TOKENS.text} size={railSize*0.57}/>
          </Animated.View>)}</View>
      </View>
    </Animated.View>
    <Animated.View style={[styles.target,{backgroundColor:panel,padding:size*0.027,opacity:ramp(t,[840,1510,2430,2980],[0,1,1,0]),transform:[{translateY:ramp(t,[840,1220,1510,2430,2980],[32,6,0,0,26])}]}]}>
      <View style={styles.handle}/><View style={styles.row}><Image source={art.orb} style={{width:size*0.095,height:size*0.095}}/>
        <View style={{flex:1}}><Text style={typeStyle(tokens,'tileTitle')} allowFontScaling={false}>Mystash</Text><Text style={typeStyle(tokens,'tileMeta')} allowFontScaling={false}>Share from this reel</Text></View>
        <Ionicons name="arrow-forward-circle" size={20} color={INTRO.arrow}/></View>
    </Animated.View>
    <Animated.View style={[styles.toast,{opacity:ramp(t,[2590,3130,4110,4570],[0,1,1,0])}]}><Text allowFontScaling={false} style={styles.chipText}>✓  Shared to Mystash</Text></Animated.View>
    <Animated.View style={[styles.result,{backgroundColor:panel,opacity:ramp(t,[4180,5030,8410,9140],[0,1,1,0]),transform:[{translateY:ramp(t,[4180,5030],[12,0])}]}]}>
      <Image source={art.product} resizeMode="contain" style={{width:'100%',height:'70%'}}/>
      <Text allowFontScaling={false} style={typeStyle(tokens,'tileTitle')}>Cover Drive 18 Pro</Text>
      <Text allowFontScaling={false} style={typeStyle(tokens,'tileMeta')}>One8 · Saved to Stash</Text>
    </Animated.View>
  </View>;
}

// Illustrative offers for the local tour. No retailer lookup or checkout is performed.
const sampleOffers = [
  { merchant: 'PUMA', domain: 'puma.com', price: 7999 },
  { merchant: 'Flipkart', domain: 'flipkart.com', price: 6499 },
  { merchant: 'Amazon', domain: 'amazon.in', price: 6999 },
];
const sampleDomains = sampleOffers.map(offer => offer.domain);
const lowestPrice = Math.min(...sampleOffers.map(offer => offer.price));

export function StashScene({size}: {size:number}) {
  const {tokens} = useThemeMode();
  const scene = WELCOME_SCENE[tokens.mode];
  const t = useClock(9950, 6050, true, 1.1);
  // Bound the preview independently of each bundled photo’s intrinsic dimensions.
  const photoHeight = Math.min(106, Math.round(size * 0.27));
  const sheetVisibility = ramp(t, [850, 1950, 8150, 9250], [0, 1, 1, 0]);
  const highlight = ramp(t, [2800, 3800, 7450, 8110], [0, 1, 1, 0]);
  const surface = {backgroundColor:tokens.color.canvasSoft, borderColor:tokens.color.border};
  const small = typeStyle(tokens, 'tileMeta');
  const title = typeStyle(tokens, 'tileTitle');
  const accent = scene.accent;
  const fill = scene.fill;
  return <View style={[styles.stage, {width:size,height:Math.max(250,size*0.94),backgroundColor:scene.shopping}]}>
    <Animated.View style={[styles.collection,{opacity:ramp(t,[950, 2000, 8200, 9250],[1,0.18,0.18,1]),
      transform:[{scale:ramp(t,[750, 1950, 8200, 9250],[1,0.94,0.94,1])}]}]}>
      <Text allowFontScaling={false} style={typeStyle(tokens,'cardTitleLarge')}>My Stash</Text>
      <View style={styles.cardPair}>
        <View style={[styles.savedTile,surface]}>
          <View style={[styles.tilePhoto,{height:photoHeight}]}><Image source={art.product} resizeMode="contain" style={full}/></View>
          <Text allowFontScaling={false} style={title}>Cover Drive 18 Pro</Text>
          <Animated.View style={[styles.buyCue,{backgroundColor:scene.cue,
            transform:[{scale:ramp(t,[0, 300, 670],[1,0.92,1])}]}]}>
            <MerchantBadges sources={sampleDomains} compact/>
            <Text allowFontScaling={false} style={small}>Buy now</Text>
          </Animated.View>
        </View>
        <View style={[styles.savedTile,surface]}>
          <View style={[styles.tilePhoto,{height:photoHeight}]}><Image source={art.cafe} resizeMode="cover" style={full}/></View>
          <Text allowFontScaling={false} style={title}>Hole in the Wall Café</Text>
          <Text allowFontScaling={false} style={small}>Bengaluru</Text>
        </View>
      </View>
    </Animated.View>
    <Animated.View style={[styles.offerSheet,surface,{opacity:sheetVisibility,
      transform:[{translateY:ramp(t,[850, 1950, 8150, 9250],[85,0,0,85])},
        {scale:ramp(t,[850, 1950, 2750, 3900, 7500, 8150],[0.90,0.96,0.96,1,1,0.96])}]}]}>
      <View style={styles.handle}/>
      <Text allowFontScaling={false} style={title}>Where to buy</Text>
      <Text allowFontScaling={false} style={small}>Cover Drive 18 Pro · Sample prices</Text>
      {sampleOffers.map(offer => {
        const cheapest = offer.price === lowestPrice;
        return <Animated.View key={offer.domain} style={[styles.offerRow,{
          transform:[{scale:cheapest?ramp(t,[2800, 3800, 7450, 8110],[1,1.05,1.05,1]):1}]}]}>
          {cheapest && <Animated.View style={[StyleSheet.absoluteFill,{borderRadius:METRICS.radius.preview,backgroundColor:fill,opacity:highlight}]}/>}
          <MerchantBadges sources={[offer.domain]} compact/>
          <View style={styles.offerMerchant}>
            <Text allowFontScaling={false} style={title}>{offer.merchant}</Text>
            {cheapest && <Animated.View style={{opacity:highlight}}><Text allowFontScaling={false} style={[small,{color:accent}]}>Lowest price</Text></Animated.View>}
          </View>
          <Text allowFontScaling={false} style={title}>₹{offer.price.toLocaleString('en-IN')}</Text>
        </Animated.View>;
      })}
    </Animated.View>
  </View>;
}

export function WatchScene({size}: {size:number}) {
  const {tokens}=useThemeMode(), t=useClock(4400,2200,true);
  return <View style={[styles.stage,{width:size,height:size/1.12,padding:'3%'}]}>
    <View style={{height:'78%',borderRadius:METRICS.radius.feature,overflow:'hidden'}}>
      <Image source={art.watch} style={full}/>
      <View style={[styles.chip,{top:10}]}><Text style={styles.chipText}>Watch</Text></View>
      <View style={[styles.chip,{bottom:18}]}><Text style={styles.chipText}>Shop this post  ›</Text></View>
    </View>
    <Animated.View style={[styles.strip,{opacity:ramp(t,[450,900,3400,4000],[0,1,1,0]),transform:[{translateY:ramp(t,[450,1000,3400,4000],[32,0,0,32])}]}]}>
      {[art.shoe,art.audio,art.gadget].map((source,i)=><Image key={i} source={source} style={{width:'30%',aspectRatio:1,borderRadius:METRICS.radius.preview,borderColor:tokens.color.canvasSoft,borderWidth:2}}/>)}
    </Animated.View>
  </View>;
}

const styles=StyleSheet.create({
  star:{position:'absolute',width:1,height:1,borderRadius:1,backgroundColor:INTRO.star,opacity:0.14},
  space:{flex:1,backgroundColor:spaceInk,alignItems:'center',justifyContent:'center',gap:METRICS.space.controlInset},
  stage:{overflow:'hidden',borderRadius:18,alignSelf:'center'}, center:{justifyContent:'center'},
  result:{position:'absolute',top:'8%',bottom:'8%',left:'10%',right:'10%',borderRadius:18,padding:METRICS.space.controlInset,alignItems:'center',justifyContent:'center',gap:METRICS.space.badgeInset},
  halo:{position:'absolute',left:'5%',top:'15%',width:'92%',height:'70%',borderRadius:180,borderWidth:1,transform:[{rotate:'-20deg'}]},
  reel:{position:'absolute',left:'15%',width:'69%',height:'77%',borderRadius:METRICS.radius.xxl,overflow:'hidden'},
  rail:{position:'absolute',right:'4%',bottom:'7%',gap:METRICS.space.hair}, row:{flexDirection:'row',alignItems:'center',gap:METRICS.space.xs},
  target:{position:'absolute',left:'8%',bottom:'9%',width:'62%',borderRadius:15,elevation:3,shadowColor:INTRO.shadow,shadowOpacity:0.16,shadowRadius:8,shadowOffset:{width:0,height:3}},
  handle:{width:24,height:3,alignSelf:'center',backgroundColor:INTRO.handle,borderRadius:2,marginBottom:5},
  toast:{alignSelf:'center',position:'absolute',top:'12%',backgroundColor:INTRO.toast,paddingVertical:METRICS.space.compactInset,paddingHorizontal:METRICS.space.sm,borderRadius:METRICS.radius.lg},
  chipText:{color:IMMERSIVE_TOKENS.text,fontSize:METRICS.fontSize.micro,fontWeight:METRICS.fontWeight.semibold},
  collection:{flex:1,justifyContent:'center',padding:METRICS.space.sm,gap:METRICS.space.controlInset},
  cardPair:{flexDirection:'row',gap:METRICS.space.xs,alignItems:'stretch'},
  savedTile:{flex:1,minWidth:0,borderRadius:14,borderWidth:StyleSheet.hairlineWidth,padding:7,gap:5},
  tilePhoto:{alignSelf:'stretch',borderRadius:METRICS.radius.sm,overflow:'hidden'},
  buyCue:{marginTop:'auto',flexDirection:'row',alignItems:'center',justifyContent:'center',gap:METRICS.space.xxs,borderRadius:7,paddingVertical:5},
  offerSheet:{position:'absolute',bottom:'6%',left:'5%',right:'5%',padding:METRICS.space.sm,gap:METRICS.space.badgeInset,borderWidth:StyleSheet.hairlineWidth,borderRadius:17},
  offerRow:{minHeight:36,flexDirection:'row',alignItems:'center',gap:7,paddingHorizontal:METRICS.space.xs,paddingVertical:METRICS.space.badgeInset},
  offerMerchant:{flex:1},
  chip:{position:'absolute',left:12,borderRadius:METRICS.radius.lg,paddingVertical:METRICS.space.xxs,paddingHorizontal:METRICS.space.controlInset,backgroundColor:INTRO.chip},
  strip:{flexDirection:'row',justifyContent:'center',gap:5,marginTop:-12},
});
