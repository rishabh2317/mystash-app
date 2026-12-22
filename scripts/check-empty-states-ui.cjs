/* Offline rendering of the real failure component, buttons and typography. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const React = require('react');
const {renderToStaticMarkup} = require('react-dom/server');
const web = require('react-native-web');
const ts = require('typescript');
const root = path.dirname(require.resolve('../package.json')), cache = new Map();
let tokens, scale = 1, viewportWidth=390, viewportHeight=844, actions = [], surfaces = [], tab='collections';
const react={...React,useState(initial){const real=React.useState(initial);return initial==='saved'?[tab,v=>{tab=v;}]:real;}};
const native = {...web,
  FlatList: props=>React.createElement(web.View,null,props.ListHeaderComponent,props.data.length?props.data.map((item,index)=>React.createElement(React.Fragment,{key:index},props.renderItem({item,index}))):props.ListEmptyComponent,props.ListFooterComponent),
  useWindowDimensions:()=>({width:viewportWidth,height:viewportHeight,fontScale:scale}),
  Image: props => {surfaces.push(props);const png=fs.readFileSync(props.source);const intrinsic={width:png.readUInt32BE(16),height:png.readUInt32BE(20)};return React.createElement('img',{src:'data:image/png;base64,'+png.toString('base64'),alt:'',style:{...intrinsic,...web.StyleSheet.flatten(props.style)}});},
  View: props => {surfaces.push(props);return React.createElement(web.View,props);},
  Text: props => {const style=web.StyleSheet.flatten(props.style)??{};return React.createElement(web.Text,{...props,style:[style,{fontSize:style.fontSize*scale,lineHeight:style.lineHeight*scale}]});},
  Pressable: props => {actions.push(props);return React.createElement(web.Pressable,props);},
};
function load(file) {
  if (file.endsWith('.png')) return file;
  const filename=['.ts','.tsx'].map(ext=>file+ext).find(fs.existsSync)??file;
  if(cache.has(filename))return cache.get(filename).exports;
  const mod=new Module(filename,module);cache.set(filename,mod);
  mod.require=id=>{
    if(id==='react')return react;
    if(id==='react-native')return native;
    if(id==='@/components/status/SkeletonBlock'||id==='./SkeletonBlock')return {SkeletonBlock:()=>null};
    if(id==='@/src/hooks/useDiscoverCreators')return {useDiscoverCreators:()=>({items:[],loading:false})};
    if(id==='@/src/ui/usePrefersReducedMotion')return {usePrefersReducedMotion:()=>true};
    if(id==='@/components/profile/DiscoverCreatorsSection')return {DiscoverCreatorsSection:()=>null};
    if(id==='react-native-safe-area-context')return {useSafeAreaInsets:()=>({top:0,bottom:0,left:0,right:0})};
    if(id==='expo-router')return {useFocusEffect(){},useRouter:()=>({navigate(){}})};
    if(id==='expo-linear-gradient')return {LinearGradient:web.View};
    if(id==='react-native-svg')return {__esModule:true,default:'svg',Defs:'defs',Rect:'rect',Mask:'mask',Stop:'stop',Path:'path',Image:'image',LinearGradient:'linearGradient',RadialGradient:'radialGradient'};
    if(id==='expo-image')return {Image:web.Image};
    if(id==='@/components/collection/PublicCollectionTile')return {PublicCollectionTile:({collection})=>React.createElement(web.Text,null,collection.collectionId)};

    if(id==='@/contexts/ThemeContext')return {useThemeMode:()=>({tokens})};
    if(id==='@/src/theme/useThemeTokens')return {useThemeTokens:()=>tokens};
    if(id==='@expo/vector-icons')return {Ionicons:()=>null};
    if(id.startsWith('@/'))return load(path.join(root,id.slice(2)));
    if(id.startsWith('.'))return load(path.resolve(path.dirname(filename),id));
    return require(id);
  };
  mod._compile(ts.transpileModule(fs.readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText,filename);
  return mod.exports;
}
const {IllustratedEmptyState}=load(path.join(root,'components/status/IllustratedEmptyState'));
const {SignedOutSettings}=load(path.join(root,'components/settings/SignedOutSettings'));
const {getThemeTokens,PRIMARY_ACTION_COLORS}=load(path.join(root,'src/theme/tokens'));
const {EMPTY_STATES}=load(path.join(root,'src/ui/emptyStates'));
let checks=0;
for(const theme of ['titanium','nebula'])for(const width of [320,390,430])for(scale of [1,2])for(const height of [640,844]) {
  viewportWidth=width;viewportHeight=height;
  tokens=getThemeTokens(theme);
  for(const key of ['find','collections','settings']) {
    actions=[];surfaces=[];let primary=0,secondary=0;
    const copy=key==='find'?{...EMPTY_STATES.find,action:'Sign in'}:EMPTY_STATES[key];
    const html=renderToStaticMarkup(React.createElement(web.View,{style:{width}},React.createElement(IllustratedEmptyState,{...copy,variant:key==='collections'?'card':'page',onAction:()=>primary++,onSecondaryAction:()=>secondary++})));
    assert.ok(html.includes(copy.title)&&html.includes(copy.body));
    assert.equal(primary,0);assert.equal(secondary,0);
    const main=actions.find(a=>a.accessibilityLabel===copy.action);
    assert.ok(main);assert.ok(web.StyleSheet.flatten(main.style).minHeight>=48);
    assert.equal(web.StyleSheet.flatten(main.style).backgroundColor,PRIMARY_ACTION_COLORS[tokens.mode].fill);
    main.onPress();assert.equal(primary,1);
    if(copy.secondaryAction){actions.find(a=>a.accessibilityLabel===copy.secondaryAction).onPress();assert.equal(secondary,1);}
    const image=surfaces.find(p=>p.source===copy.artwork);
    assert.ok(image&&image.resizeMode==='contain'&&image.accessible===false);
    assert.ok(fs.existsSync(copy.artwork));
    const style=web.StyleSheet.flatten(image.style);
    assert.ok(Number.isFinite(style.width)&&Number.isFinite(style.height),'explicit dimensions override native PNG intrinsic size');
    const box=surfaces.find(p=>p.style?.overflow==='hidden'&&p.style?.flexShrink===0).style;
    assert.ok(box.height<=Math.min(height*0.28,key==='collections'?164:240));
    assert.ok(box.width<=width-32);
    const art=copy.artworkBounds,scaleX=style.width/art.width,scaleY=style.height/art.height;
    assert.ok(Math.abs(scaleX-scaleY)<1e-9,'the artwork is never distorted');
    const left=style.marginLeft+art.visLeft*scaleX,top=style.marginTop+art.visTop*scaleY;
    assert.ok(left>=-0.01&&top>=-0.01&&left+art.visWidth*scaleX<=box.width+0.01&&top+art.visHeight*scaleY<=box.height+0.01,'visible art fits its bounded box');
    assert.equal(surfaces[0].style.height,undefined,'content can grow for large text');checks++;
  }
  actions=[];let signIn=0,privacy=0,terms=0;
  const html=renderToStaticMarkup(React.createElement(SignedOutSettings,{onSignIn:()=>signIn++,onPrivacy:()=>privacy++,onTerms:()=>terms++}));
  assert.ok(html.includes('Make Mystash yours')&&html.includes('Legal &amp; privacy'));
  for(const label of ['Sign in','Privacy policy','Terms of service']) {
    const action=actions.find(a=>a.accessibilityLabel===label);assert.ok(action,label);action.onPress();
  }
  assert.deepEqual([signIn,privacy,terms],[1,1,1]);checks++;
}
const {PersonalProfile}=load(path.join(root,'components/profile/PersonalProfile'));
for(const theme of ['titanium','nebula']){
  tokens=getThemeTokens(theme);tab='collections';actions=[];let created=0,explored=0;
  const props={creator:{userId:'fixture',username:'fixture',creatorStatus:'ACTIVE',followersCount:1,followingCount:2,collectionCount:0},collections:[],saved:[],onCreateCollection:()=>created++,onExploreCreators:()=>explored++,onEditPress(){},onSharePress(){},onPressCollection(){},onPressStat(){}};
  for (const status of ['NONE', 'ONBOARDING', 'SUSPENDED']) {
    actions=[];
    const account = renderToStaticMarkup(React.createElement(PersonalProfile, {
      ...props, creator:{...props.creator,creatorStatus:status},
      collections:[{collectionId:'hidden-collection'}], saved:[{collectionId:'saved-collection'}],
    }));
    assert.ok(actions.some(a=>a.accessibilityLabel==='Following'));
    assert.ok(actions.some(a=>a.accessibilityLabel==='Edit profile'));
    assert.ok(!actions.some(a=>a.accessibilityLabel==='Share profile'));
    assert.ok(account.includes('Saved collections') && account.includes('saved-collection'));
    assert.ok(!account.includes('hidden-collection') && !account.includes('Your story starts here'));
    assert.equal(account.includes('Become a creator'),status==='NONE');
    assert.equal(account.includes('Finish creator setup'),status==='ONBOARDING');
    checks++;
  }
  actions=[];
  let html=renderToStaticMarkup(React.createElement(PersonalProfile,props));
  assert.ok(actions.some(a=>a.accessibilityLabel==='Share profile'));
  assert.ok(html.includes('Creator Studio'));
  assert.ok(html.includes('Your story starts here'));
  assert.equal(actions.filter(a=>a.accessibilityLabel==='Create a collection').length,1,'one collection CTA when empty');
  actions.find(a=>a.accessibilityLabel==='Create a collection').onPress();
  actions.find(a=>a.accessibilityLabel==='Explore creators').onPress();assert.deepEqual([created,explored],[1,1]);checks++;
  tab='saved';html=renderToStaticMarkup(React.createElement(PersonalProfile,props));
  assert.ok(html.includes('No saved collections yet')&&html.includes('Watch and save collections')&&!html.includes('Your story starts here'));checks++;
  tab='collections';html=renderToStaticMarkup(React.createElement(PersonalProfile,{...props,collections:[{collectionId:'loaded-collection'}]}));
  assert.ok(html.includes('loaded-collection')&&!html.includes('Your story starts here'));checks++;
}
console.log(JSON.stringify({passed:true,checks,themes:2,widths:[320,390,430],heights:[640,844],fontScales:[1,2],nativeExecution:false}));
