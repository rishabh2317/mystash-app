/* Offline SSR and interaction adapters. No app/server, dotenv, providers or native build. */
const fs=require('node:fs'),path=require('node:path'),Module=require('node:module'),assert=require('node:assert/strict');
const {Buffer}=require('node:buffer');
global.__DEV__=false;
const React=require('react'),{renderToStaticMarkup}=require('react-dom/server'),web=require('react-native-web'),ts=require('typescript');
const ionRoot=path.join(path.dirname(require.resolve('@expo/vector-icons/package.json')),'build/vendor/react-native-vector-icons');
const ionCodepoints=require(path.join(ionRoot,'glyphmaps/Ionicons.json'));
const root=path.dirname(require.resolve('../package.json')),cache=new Map(),output=process.env.FIND_RENDER_DIR;
let tokens,platform='ios',dimensions={width:390,height:844,fontScale:1,scale:1},actions=[],images=[],lists=[],navigation=[],apiCalls=[],keyboardAvoiders=[],visibleModals=[],overrideStates=null,stateIndex=0,stateWrites=[],clipboardReads=0,clipboardSupported=true;
let fixtureFindings=[], recordMenuTrigger=false;
let stashCart={items:[],itemCount:0,status:'ready',refresh:async()=>{},removeItem:async()=>{}};
let signedIn=true,authLoading=false,history,detail,capture,params={},imageSupported=true,imageResult=null;
const adapter={...React,useState(initial){const pair=React.useState(initial),index=stateIndex++;return overrideStates?[index in overrideStates?overrideStates[index]:pair[0],value=>{if(index in overrideStates || recordMenuTrigger)stateWrites.push({index,value});}]:pair;}};
const native={...web,Linking:{openURL:async url=>{apiCalls.push(['openURL',url]);}},useWindowDimensions:()=>dimensions,Platform:{...web.Platform,OS:platform,select:choices=>choices[platform]??choices.default},
 Pressable:props=>{actions.push(props);return React.createElement(web.Pressable,props);},
 FlatList:props=>{lists.push(props);return React.createElement(web.FlatList,props);},
 Text:props=>{const flat=web.StyleSheet.flatten(props.style)??{};return React.createElement(web.Text,{...props,style:[props.style,props.allowFontScaling===false?null:{fontSize:flat.fontSize?flat.fontSize*dimensions.fontScale:undefined,lineHeight:flat.lineHeight?flat.lineHeight*dimensions.fontScale:undefined}]});},
 TextInput:props=>React.createElement(web.TextInput,props),Modal:props=>{if(!props.visible)return null;visibleModals.push(props);return React.createElement(web.View,{style:{position:'absolute',zIndex:100,top:0,bottom:0,left:0,right:0}},props.children);},Keyboard:{dismiss(){}},KeyboardAvoidingView:props=>{keyboardAvoiders.push(props);return React.createElement(web.View,{style:props.style},props.children);}};
const router={navigate:value=>navigation.push(['navigate',value]),push:value=>navigation.push(['push',value]),replace:value=>navigation.push(['replace',value]),back:()=>navigation.push(['back']),canGoBack:()=>false,setParams:value=>navigation.push(['params',value])};
const glyphs={'sparkles-outline':'✦','play-outline':'▷','search-outline':'⌕','layers-outline':'▱','bag-handle-outline':'♧','person-outline':'♙','notifications-outline':'♧','chevron-forward-outline':'›','arrow-back':'‹','arrow-back-outline':'‹','link-outline':'↗','scan-outline':'▣','camera-outline':'◎','film-outline':'▣','logo-youtube':'▷','alert-circle-outline':'!','ellipse-outline':'◌','image-outline':'▧','cube-outline':'◇','location-outline':'⌾'};
const api=new Proxy({}, {get:(_target,name)=>async(...args)=>{apiCalls.push([name,...args]);return name==='suggestions'?{products:[],places:[]}:{};}});
const tabHaptics=[];
let focusedTab='find';
function Tabs(props){return React.createElement(web.View,{style:[props.screenOptions.tabBarStyle,{flexDirection:'row',alignItems:'stretch'}]},React.Children.map(props.children,child=>React.isValidElement(child)?React.cloneElement(child,{defaultButton:props.screenOptions.tabBarButton}):child));}
Tabs.Screen=function TabScreen(props){
 if(props.options.href===null)return null;
 const focused=props.name===focusedTab;
 const children=React.createElement(React.Fragment,null,props.options.tabBarIcon?.({color:tokens.color.text,focused}),React.createElement(web.Text,{style:{fontFamily:tokens.fontFamily.medium,fontSize:12,color:tokens.color.text}},props.options.title));
 const tabProps={'aria-selected':focused,'aria-label':props.options.title,accessibilityRole:'tab',style:{flex:1,minWidth:0},onPress:()=>navigation.push(['tab',props.name]),children};
 const button=props.options.tabBarButton??props.defaultButton;
 return button?button(tabProps):React.createElement(web.View,{...tabProps,onPress:undefined,style:{flex:1,minWidth:0,alignItems:'center',justifyContent:'center',gap:4}},children);
};
function load(file){
 const filename=['.ts','.tsx','/index.ts','/index.tsx'].map(ext=>file+ext).find(fs.existsSync)??file;
 if(cache.has(filename))return cache.get(filename).exports;
 const mod=new Module(filename,module);mod.filename=filename;cache.set(filename,mod);
 mod.require=id=>{
  if(id.endsWith('.webp'))return {uri:'data:image/webp;base64,'+fs.readFileSync(path.resolve(path.dirname(filename),id)).toString('base64')};
  if(id.endsWith('.png')){
    const local=id.startsWith('@/')?path.join(root,id.slice(2)):path.resolve(path.dirname(filename),id);
    if(fs.existsSync(local)){const bytes=fs.readFileSync(local);return {uri:'data:image/png;base64,'+bytes.toString('base64'),width:bytes.readUInt32BE(16),height:bytes.readUInt32BE(20)};}
    return {uri:'file:///official-branding-fixture.png'};
  }
  if(id==='react')return adapter;
  if(id==='react-native')return native;
  if(id==='@/contexts/ThemeContext'||id==='@/src/theme/useThemeTokens')return{useThemeMode:()=>({tokens,mode:tokens.mode,isLight:tokens.mode==='titanium'}),useThemeTokens:()=>tokens};
  if(id==='@/contexts/AuthContext')return{useAuth:()=>({user:signedIn?{id:'owner',email:'fixture@example.invalid'}:null,session:signedIn?{user:{id:'owner'},access_token:'FIXTURE_PRIVATE_TOKEN'}:null,loading:authLoading})};
  if(id==='@/contexts/CartContext')return{useCartOptional:()=>({itemCount:7,refresh:async()=>{}}),useCart:()=>stashCart};
  if(id==='@react-navigation/native')return{useFocusEffect(){},useIsFocused:()=>true};
  if(id==='@react-navigation/bottom-tabs')return{useBottomTabBarHeight:()=>80};
  if(id==='@/src/hooks/useStashProductPages')return{useStashProductPages:()=>({
   categories:['Electronics'],state:{loaded:true,rows:[...stashCart.items.map(load(path.join(root,'src/ui/bag')).bagItemFromLine),
    ...fixtureFindings.map(finding=>({cartItemId:'private:'+finding.id,finding}))],publications:[]}
  })};
  if(id==='@/src/hooks/useImportSharesPoll')return{useImportSharesPoll:()=>({shares:[],loaded:true,refresh:async()=>{}})};
  if(id==='@/src/public-stash/usePublicStashOwner')return{usePublicStashOwner:()=>({enabled:false})};
  if(id==='@/components/public-stash/PublicStashControls')return{PublicStashControls:()=>null,PublicationMenu:()=>null};
  if(id==='@/components/commerce/StashSignedOutState')return{StashSignedOutState:()=>null};
  if(id==='@/contexts/NotificationsContext')return{useNotificationsContext:()=>({enabled:true,unread:{unread:2,capped:false}})};
  if(id==='@/src/hooks/useFindHistory')return{useFindHistory:(filter,options)=>({...history,items:options?.supplemental?history.items.filter(item=>item.outcome.category===filter):history.items,refresh:async()=>{apiCalls.push(['refresh']);},loadMore:async()=>{apiCalls.push(['loadMore']);}})};
  if(id==='@/src/hooks/useFindActivity')return{useFindActivity:()=>({...history,items:load(path.join(root,'src/state/findActivityController')).selectFindActivityCards(history.items),refresh:async()=>{apiCalls.push(['refreshActivity']);}})};
  if(id==='@/src/hooks/useFindDetail')return{useFindDetail:()=>({...detail,refresh:async()=>{apiCalls.push(['refreshDetail']);},run:async(_key,fn)=>{await fn();return true;}})};
  if(id==='@/src/hooks/useFindCapture')return{useFindCapture:()=>({...capture,setInput:value=>apiCalls.push(['input',value]),submit:async()=>{apiCalls.push(['submit']);},clearAck:()=>{}})};
  if(id==='@/src/services/commerceCountry')return{commerceScope:()=> 'test'};
  if(id==='@/src/hooks/useFindImageCapture')return{useFindImageCapture:()=>({supported:imageSupported,busy:false,result:imageResult,capture:async origin=>apiCalls.push(['imageCapture',origin]),openSettings:async()=>apiCalls.push(['settings'])})};
  if(id==='@/src/services/captureRuntime')return{imageOutbox:{list:async()=>[],remove:async()=>{}},retryImageCaptures:async()=>{}};
  if(id==='@/src/services/nativeShare')return{subscribePendingShares:()=>()=>{},notifyPendingShares(){}};
  if(id==='@/src/services/placeImages')return{placeImages:{acquire(){throw Error('Photo requests forbidden in SSR');}}};
  if(id==='@/src/services/findApi')return{findApi:api};
  if(id==='@/src/services/creatorReportApi')return{getCreatorReport:async()=>{throw Error('Network forbidden');}};
  if(id==='@/src/services/engagementApi')return{EngagementApiError:class EngagementApiError extends Error{},getMyCreatorAnalytics:async()=>null};
  if(id==='@/src/analytics/findMeasurement')return{observeFind(){}};
  if(id==='@/src/analytics/client')return{enqueueObservation(){},analyticsSnapshot:()=>({enabled:false})};
  if(id==='expo-modules-core')return{requireOptionalNativeModule:()=>clipboardSupported?({getStringAsync:async()=>{clipboardReads++;return 'https://example.com/item';}}):null};
  if(id==='@/src/analytics/hooks')return{useQualifiedExposure:()=>({current:null}),useMeasuredOpen(){}};
  if(id==='@/src/services/supabase'||id==='./supabase')return{supabase:{auth:{getSession:async()=>({data:{session:{user:{id:transportOwner},access_token:'dummy'}}})}}};
  if(id==='@/src/ui/useAppToast')return{useAppToast:()=>({showToast(){},clearToast(){}})};
  if(id==='@/components/feed/FeedProductSheet')return{FeedProductSheet:()=>null};
  if(id==='@/components/place/PlaceSourceVideoModal'||id==='./PlaceSourceVideoModal')return{PlaceSourceVideoModal:()=>null};
  if(id==='expo-status-bar')return {StatusBar:()=>null};
  if(id==='expo-linear-gradient')return{LinearGradient:props=>React.createElement(web.View,{pointerEvents:props.pointerEvents,style:[props.style,{backgroundImage:`linear-gradient(${props.start?.y===props.end?.y&&props.start?.x<props.end?.x?90:180}deg, ${props.colors.map((color,i)=>`${color} ${(props.locations?.[i]??i/(props.colors.length-1))*100}%`).join(', ')})`}]},props.children)};
  if(id==='expo-haptics')return{impactAsync:async()=>{},notificationAsync:async()=>{},selectionAsync:async()=>{tabHaptics.push('selection');},performAndroidHapticsAsync:async type=>{tabHaptics.push(type);},AndroidHaptics:{Clock_Tick:'clock-tick'},ImpactFeedbackStyle:{Light:'light'},NotificationFeedbackType:{Success:'success'}};
  if(id==='@/src/services/placesApi')return{fetchAllPlaces:async()=>({items:[]})};
  if(id==='@/src/hooks/useDiscoverCreators')return{useDiscoverCreators:()=>({items:[],loading:false})};
  if(id==='@/components/profile/ProfileIdentityHeader')return{ProfileIdentityHeader:props=>React.createElement(web.View,null,props.statsSlot,props.action)};
  if(id==='@/components/profile/ProfileStatsStrip')return{ProfileStatsStrip:()=>null};
  if(id==='@/components/profile/DiscoverCreatorsSection')return{DiscoverCreatorsSection:()=>React.createElement(web.Text,null,'Discover creators fixture')};
  if(id==='@/components/collection/PublicCollectionTile')return{PublicCollectionTile:()=>null};
  if(id==='@react-navigation/elements')return{PlatformPressable:native.Pressable};
  if(id==='react-native-safe-area-context')return{useSafeAreaInsets:()=>({top:platform==='ios'?47:24,bottom:platform==='ios'?34:24,left:0,right:0}),SafeAreaView:native.View};
  if(id.endsWith('/FindTabActions'))return {useFindTabAction:()=>({})};
    if(id==='expo-router')return{useRouter:()=>router,usePathname:()=>'/'+focusedTab,useLocalSearchParams:()=>params,useFocusEffect(){},Tabs,Redirect:props=>React.createElement(web.Text,null,`Redirect ${props.href}`),Stack:Object.assign(props=>React.createElement(web.View,null,props.children),{Screen:()=>null})};
  if(id==='@expo/vector-icons')return{MaterialCommunityIcons:()=>null,Ionicons:props=>React.createElement('span',{'aria-hidden':true,style:{fontSize:props.size,color:props.color,lineHeight:1,fontFamily:output?'Ionicons':undefined}},output?String.fromCodePoint(ionCodepoints[props.name]??0x25c7):(glyphs[props.name]??'◇'))};
  if(id==='react-native-svg'){const element=name=>function SvgElement(props){return React.createElement(name,props,props.children);};return{__esModule:true,default:element('svg'),Line:element('line'),Rect:element('rect'),Ellipse:element('ellipse'),G:element('g'),LinearGradient:element('linearGradient'),Circle:element('circle'),Path:element('path'),Defs:element('defs'),RadialGradient:element('radialGradient'),Stop:element('stop')};}
  if(id==='expo-image')return{Image:props=>{images.push(props);const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="500" height="400"><defs><linearGradient id="a" x2="1" y2="1"><stop stop-color="#b7c8bd"/><stop offset="1" stop-color="#6b837c"/></linearGradient></defs><rect width="500" height="400" fill="url(#a)"/><circle cx="410" cy="82" r="45" fill="#f2dcc0"/><path d="M0 360L150 110L250 260L340 170L500 390V400H0" fill="#294840"/><path d="M150 110L183 167L143 152L112 174Z" fill="#eef0e8"/><text x="30" y="370" fill="#edf0e9" font-family="sans-serif" font-size="22">Offline visual fixture</text></svg>`;return React.createElement('img',{src:`data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`,alt:'',style:{width:'100%',height:'100%',objectFit:'cover',position:'absolute',inset:0}});}};
  if(id==='react-native-reanimated')return{__esModule:true,default:{View:web.View},useReducedMotion:()=>true,ReduceMotion:{System:"system"},Easing:{inOut:x=>x,out:x=>x,cubic:x=>x*x*x,quad:()=>{}},useSharedValue:value=>({value}),useAnimatedStyle:()=>({}),withTiming:x=>x,withRepeat:x=>x};
  if(id==='@/src/ui/usePrefersReducedMotion')return{usePrefersReducedMotion:()=>true};
  if(id.startsWith('@/'))return load(path.join(root,id.slice(2)));
  if(id.startsWith('.'))return load(path.resolve(path.dirname(filename),id));
  return require(id);
 };
 mod._compile(ts.transpileModule(fs.readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.React,esModuleInterop:true}}).outputText,filename);
 return mod.exports;
}
const {getThemeTokens}=load(path.join(root,'src/theme/tokens')),{findFixture,findDetailFixture}=load(path.join(root,'src/ui/findTestFixtures'));
const SavedFindScreen=load(path.join(root,'app/stash/private-product/[productId]')).default;
const History=load(path.join(root,'app/(tabs)/find/history')).default;
const Dashboard=load(path.join(root,'app/(tabs)/find/index')).default,Detail=load(path.join(root,'app/(tabs)/find/[findId]')).default,Capture=load(path.join(root,'app/(tabs)/find/capture')).default;
const {AppTabBar}=load(path.join(root,'components/chrome/AppTabBar')),{FindImage}=load(path.join(root,'components/find/FindImage'));
const {PersonalProfile}=load(path.join(root,'components/profile/PersonalProfile'));
const CreatorAnalyticsScreen=load(path.join(root,'components/analytics/CreatorAnalyticsScreen')).default;
const {SearchResultsTabs}=load(path.join(root,'components/search/SearchResultsTabs'));
const PrivacyScreen=load(path.join(root,'app/settings/privacy')).default;
const {PendingImageCaptures}=load(path.join(root,'components/find/PendingImageCaptures'));
const StashScreen=load(path.join(root,'app/(tabs)/stash')).default;
const SourceScreen=load(path.join(root,'app/stash/source/[sourceId]')).default;
const {FindPasteSheet}=load(path.join(root,'components/find/FindPasteSheet'));
const {FindActivity,FindActivityPreviewRows}=load(path.join(root,'components/find/FindActivity'));
const {findActivityPreviews}=load(path.join(root,'src/ui/findDashboard'));
const baseHistory=()=>({owner:'owner',filter:'completed',source:'all',items:Array.from({length:8},(_,i)=>({...findFixture(i+1),thumbnailUrl:i<2?'https://fixture.invalid/preview.jpg':null})),counts:{all:1205,processing:10,completed:1190,attention:5,saved:900},loaded:true,refreshing:false,loadingMore:false,cursor:'more',error:null,moreError:null});
function reset(){visibleModals=[];actions=[];images=[];lists=[];navigation=[];apiCalls=[];keyboardAvoiders=[];overrideStates=null;stateIndex=0;stateWrites=[];signedIn=true;authLoading=false;params={};history=baseHistory();detail={data:findDetailFixture(),loaded:true,refreshing:false,pending:null,error:null,actionError:null};capture={owner:'owner',input:'https://example.com/product',busy:false,error:null,ack:null};}
function render(Component,props={},withTabs=false){stateIndex=0;return renderToStaticMarkup(React.createElement(web.View,{style:{width:dimensions.width,height:dimensions.height,backgroundColor:tokens.color.canvasSoft}},React.createElement(Component,props),withTabs?React.createElement(AppTabBar):null));}
function save(name,body){if(!output || (process.env.WELCOME_RENDER_ONLY && !name.startsWith('welcome-')))return;fs.mkdirSync(output,{recursive:true});const sheet=web.StyleSheet.getSheet();fs.copyFileSync(path.join(ionRoot,'Fonts/Ionicons.ttf'),path.join(output,'Ionicons.ttf'));let fonts='@font-face{font-family:Ionicons;src:url(Ionicons.ttf)}';for(const [weight,face] of [['400','Regular'],['500','Medium'],['600','SemiBold'],['700','Bold']]){const font=path.join(root,`node_modules/@expo-google-fonts/inter/${weight}${face}/Inter_${weight}${face}.ttf`);if(fs.existsSync(font)){fs.copyFileSync(font,path.join(output,path.basename(font)));fonts+=`@font-face{font-family:Inter_${weight}${face};src:url(${path.basename(font)})}`;}}
 fs.writeFileSync(path.join(output,`${name}.html`),`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${fonts}${sheet.textContent}html,body{margin:0;background:${tokens.color.canvasSoft};width:100%;height:100%}</style></head><body>${body}<script>document.fonts.ready.then(()=>{const w=document.documentElement.clientWidth;const overflow=[];for(const e of document.querySelectorAll('div,span,input')){const r=e.getBoundingClientRect();if(r.width>0&&(r.left< -1||r.right>w+1)&&getComputedStyle(e).position!=='absolute')overflow.push({tag:e.tagName,text:e.textContent.slice(0,32),left:r.left,right:r.right});}document.body.dataset.horizontalOverflow=JSON.stringify(overflow.slice(0,8));});</script></body></html>`);}
let checks=0,transportOwner='owner';
const oldFetch=global.fetch,oldAbort=global.AbortController;global.AbortController=require('abort-controller').AbortController;global.fetch=async()=>{throw Error('Live network forbidden');};
async function main(){
 process.env.EXPO_PUBLIC_MYSTASH_INGEST_URL='https://fixture.invalid';
 const {ProfileAuthForm}=load(path.join(root,'components/profile/ProfileAuthForm'));
 for(const theme of ['titanium','nebula'])for(const width of [320,360,432])for(const fontScale of [1,2]){
  platform='android';native.Platform.OS=platform;tokens=getThemeTokens(theme);
  dimensions={width,height:width===432?960:800,fontScale,scale:1};
  for(const authMode of ['signin','signup']){
   reset();
   const events=[];
   const html=render(ProfileAuthForm,{step:'form',authMode,name:'',email:'',password:'',confirmPassword:'',
    submitting:false,onChangeMode:mode=>events.push(mode),onSubmit:()=>events.push('submit'),
    onGoogle:()=>events.push('google'),onForgotPassword:()=>events.push('reset')});
   const signup=authMode==='signup';
   assert.equal(html.includes('Confirm password'),signup);
   assert.equal(html.includes('Display name'),signup);
   assert.equal(html.includes('Forgot password?'),!signup);
   const other=signup?'Sign in':'Create account';
   actions.find(a=>a.accessibilityRole==='tab' && a.accessibilityLabel===other).onPress();
   actions.find(a=>a.accessibilityRole==='button' && a.accessibilityLabel===(signup?'Create account':'Sign in')).onPress();
   actions.find(a=>a.accessibilityLabel==='Continue with Google').onPress();
   if(!signup)actions.find(a=>a.accessibilityLabel==='Forgot password?').onPress();
   assert.deepEqual(events,signup?['signin','submit','google']:['signup','submit','google','reset']);
   checks+=4;
  }
 }
 const {Welcome}=load(path.join(root,'components/welcome/Welcome'));
 const {SpaceSplash}=load(path.join(root,'components/welcome/Scenes'));
 for(const theme of ['titanium','nebula'])for(const os of ['android','ios'])for(const width of [320,390]){
  platform=os;native.Platform.OS=os;tokens=getThemeTokens(theme);
  dimensions={width,height:width===320?640:844,fontScale:1,scale:1};
  for(const progress of [0,0.6,1]){
   const cover=render(SpaceSplash,{progress});
   assert.ok(cover.includes('role="progressbar"'));
   assert.ok(cover.includes(`aria-valuenow="${Math.round(progress*100)}"`));
   checks+=2;
  }
  const {FindCard}=load(path.join(root,'components/find/FindCard'));
  const video={...findFixture(),title:'A long video\nwith a second line',merchantProviders:['flipkart.com','www.flipkart.com','amazon.in']};
  const card=render(FindCard,{item:video,onPress(){}});
  assert.ok(card.includes('A long video with a second line'));
  assert.ok(card.includes('Providers: flipkart.com, amazon.in'));
  checks+=2;
  if(output)save(`welcome-splash-${theme}-${os}-${width}`,render(SpaceSplash,{progress:1}));
  for(const page of [0,1,2]){
   reset();overrideStates=[page];const destinations=[];
   const html=render(Welcome,{onFinish:destination=>destinations.push(destination)});
   assert.ok(html.includes(`Page ${page+1} of 3`));
   assert.ok(!html.includes('Opening Mystash'), 'Welcome pages must not replay the loading cover');
   checks++;
   if(page===0)assert.match(html,/Cover Drive 18 Pro/);
   if(page===1){
    for(const label of ['Sample prices','PUMA','Amazon','Flipkart','Lowest price','6,499']){
     assert.ok(html.includes(label), `Stash price comparison includes ${label}`);
     checks++;
    }
   }
   if(page<2){
    actions.find(a=>a.accessibilityLabel==='Next').onPress();
    assert.deepEqual(stateWrites.at(-1),{index:0,value:page+1});
    actions.find(a=>a.accessibilityLabel==='Skip').onPress();
    assert.equal(destinations.pop(),'find');
    checks+=2;
   }
   const forward=actions.find(a=>a.accessibilityLabel===(page===2?'Start a Find':'Next page'));
   forward.onPress();
   if(page<2)assert.deepEqual(stateWrites.at(-1),{index:0,value:page+1});
   else assert.deepEqual(destinations,['find']);
   actions.find(a=>a.accessibilityLabel==='Previous page').onPress();
   assert.equal(stateWrites.at(-1).value,Math.max(0,page-1));
   forward.onLongPress();
   assert.equal(destinations.at(-1),'find');
   assert.equal(apiCalls.length,0);
   if(output)save(`welcome-${page}-${theme}-${os}-${width}`,html);
   checks+=5;
  }
 }
 for(const width of [320,390])for(const fontScale of [1,1.7]){
  reset(); platform='android';native.Platform.OS=platform;tokens=getThemeTokens('titanium');
  dimensions={width,height:844,fontScale,scale:1};
  const data=detail.data;
  const title='RiteBite MAX PROTEIN 7 Grain Protein Snack, Cheese & Jalapeno';
  data.products=[{...data.products[0],title,identityKey:null,catalogProductId:null,privateFinding:true,privateSaved:true,
   discovery:{label:'Search Google',kind:'google_search',url:'https://www.google.com/search?q=snack'},
   listingActions:['bigbasket.com','dawaadost.com'].map(merchant=>({id:merchant,merchant,country:'IN',label:'View listing',qualification:'Check size at store'}))}];
  data.savedSuggestions=[];data.places=[];params={findId:data.id};
  const html=render(Detail);
  assert.ok(html.includes('Where to shop') && html.includes('In My Stash'));
  assert.equal((html.match(/>Check size at store</g)||[]).length,1);
  assert.equal(actions.filter(a=>a.accessibilityRole==='link' && a.accessibilityLabel?.startsWith('View at')).length,2);
  assert.ok(!html.includes('Search Google')&&!html.includes('Add to Stash'));
  save(`detail-listings-${width}-${fontScale}`,html);
  checks++;
 }
 for(const theme of ['titanium','nebula'])for(const os of ['android','ios']){
  platform=os;native.Platform.OS=os;tokens=getThemeTokens(theme);
  for(const width of [320,360,390,414,430])for(const scale of [1,1.7]){
   dimensions={width,height:width===320?740:932,fontScale:scale,scale:1};reset();
   const html=render(Dashboard,{},true);
   const selectedTab=actions.find(action=>action['aria-label']==='Find');
   assert.equal(selectedTab['aria-selected'],true);
   assert.equal(selectedTab.accessibilityRole,'tab');
   for(const name of ['Watch','Explore','Find','Stash','Profile']){
    tabHaptics.length=0;
    actions.find(action=>action['aria-label']===name).onPressIn?.({});
    assert.deepEqual(tabHaptics,name==='Find'?[]:[os==='ios'?'selection':'clock-tick']);
    checks++;
   }
   assert.ok(html.includes('data:image/png;base64'));
   assert.equal((html.match(/>Find<\//g)||[]).length,1,'only the bottom tab retains the standalone Find label');
   assert.ok(html.includes('>Find it.<') && html.includes('>Stash it.<'));
   focusedTab='search';actions=[];
   const otherTab=render(AppTabBar);
   const idleTab=actions.find(action=>action['aria-label']==='Find');
   assert.equal(idleTab['aria-selected'],false);
   tabHaptics.length=0;idleTab.onPressIn?.({});assert.deepEqual(tabHaptics,[]);checks++;
   assert.ok(otherTab.includes('data:image/png;base64'), 'inactive Find shows the compact orb');
   assert.equal((otherTab.match(/>Find<\//g)||[]).length,1);
   idleTab.onPress();assert.deepEqual(navigation.at(-1),['tab','find']);
   if(width===320&&scale===1)save(`navigation-search-${theme}-${os}`,otherTab);
   focusedTab='find';actions=[];render(Dashboard,{},true);
   assert.ok(html.includes('Your activity') && html.includes('Find history'));
   actions.find(a=>a.accessibilityLabel==='See saved finds in My Stash').onPress();
   assert.deepEqual(navigation.at(-1),['push','/(tabs)/stash']);
   actions.find(a=>a.accessibilityLabel==='Find history').onPress();
   assert.deepEqual(navigation.at(-1),['push','/(tabs)/find/history']);
   actions=[];lists=[];
   const historyHtml=render(History);
   assert.ok(!actions.some(a=>a.accessibilityLabel==='Images'));
   assert.ok(actions.some(a=>a.accessibilityLabel==='Show source filters'));
   for(const text of ['Find history','Completed','Processing','Review','1190','10','5'])assert.ok(historyHtml.includes(text),`${theme}/${os}/${width}: ${text}`);
   const statusButtons=['Processing, 10 finds','Completed, 1190 finds','Review, 5 finds'].map(label=>actions.find(action=>action.accessibilityLabel===label));
   assert.ok(statusButtons.every(Boolean),`${theme}/${os}/${width}: all status buttons render`);
   for(const button of statusButtons){const style=web.StyleSheet.flatten(typeof button.style==='function'?button.style({pressed:false}):button.style);assert.ok(style.minHeight>=44);}
   assert.ok((width-2*tokens.space.md-2*tokens.space.xs)/3>=80,`${theme}/${os}/${width}: filter width remains usable`);
   assert.ok(!html.includes('Recently Found'));
   assert.ok(!html.includes('Ready to review')&&!html.includes('Saved 900'));
   assert.equal(html.includes('Not available yet'),false);assert.ok(lists[0].onEndReached&&lists[0].onRefresh);
   const gallery=actions.find(action=>action.accessibilityLabel==='Choose a screenshot or photo to Find'),camera=actions.find(action=>action.accessibilityLabel==='Take a photo to Find');assert.ok(gallery&&!gallery.disabled&&camera&&!camera.disabled);
   const paste=actions.find(a=>a.accessibilityLabel==='Paste a URL to Find');
   assert.ok(paste&&!paste.disabled);
   assert.deepEqual(actions.filter(a=>[paste,gallery,camera].includes(a)),[paste,gallery,camera]);
   assert.ok(html.indexOf('Your activity') < html.indexOf('Paste a URL to Find'), 'capture row follows the Find list');
   for(const control of [paste,gallery,camera]){
    const style=control.style({pressed:false});
    assert.ok(style.minHeight>=44);
    assert.notEqual(control.style({pressed:true}).backgroundColor,style.backgroundColor);
    assert.equal(typeof control.onPress,'function');
    assert.equal(control.accessibilityState.selected,undefined);
   }
   gallery.onPress();camera.onPress();assert.deepEqual(apiCalls.slice(-2),[['imageCapture','gallery'],['imageCapture','camera']]);
   const beforeNavigation=navigation.length;
   overrideStates=[{owner:'owner',source:'all'},false,null,false];actions=[];
   const screenOnly=render(Dashboard);
   assert.ok(!actions.some(a=>a.accessibilityLabel==='Find'));
   const orbArtwork=fs.readFileSync(path.join(root,'components/find/mystash-find-sphere.png')).toString('base64');
   assert.ok(!screenOnly.includes(orbArtwork), 'the large Find orb belongs to the tab bar');
   assert.ok(screenOnly.includes('Share a video link or add a photo. Products and places are saved automatically to your Stash.'));
   const banner=actions.find(a=>a.accessibilityLabel==='Find it. Stash it.');
   const mutations=apiCalls.length;
   banner.onPress();
   const cue=stateWrites.pop();
   assert.equal(cue.index,3);
   assert.equal(cue.value,true);
   assert.equal(apiCalls.length,mutations);
   checks+=3;
   actions.find(a=>a.accessibilityLabel===paste.accessibilityLabel).onPress();
   assert.deepEqual(stateWrites,[{index:1,value:true}]);
   assert.equal(navigation.length,beforeNavigation);
   actions=[];render(History);
   actions.find(action=>action.accessibilityLabel==='Processing, 10 finds').onPress();assert.deepEqual(navigation.at(-1),['params',{filter:'processing'}]);
   overrideStates[3]=true;actions=[];
   const focused=render(Dashboard);
   if(width===390&&scale===1)save(`dashboard-focused-${theme}-${os}`,focused);
   const dismiss=actions.find(a=>a.accessibilityLabel==='Dismiss capture options');
   assert.ok(dismiss);
   dismiss.onPress();
   assert.deepEqual(stateWrites.at(-1),{index:3,value:false});
   actions.findLast(a=>a.accessibilityLabel===gallery.accessibilityLabel).onPress();
   assert.deepEqual(stateWrites.at(-1),{index:3,value:false});
   if(os==='ios')visibleModals.at(-1).onDismiss();
   assert.deepEqual(apiCalls.at(-1),['imageCapture','gallery']);
   checks+=12;
   if(width===390&&scale===1)save(`dashboard-${theme}-${os}`,html);
   if(width===320&&scale===1)save(`dashboard-narrow-${theme}-${os}`,html);
   if(width===320&&scale===1.7)save(`dashboard-large-${theme}-${os}`,html);
  }
  dimensions={width:390,height:932,fontScale:1,scale:1};
  for(const variant of ['loading','empty','processing','attention','error','signed-out']){
   reset();if(variant==='loading'){history.loaded=false;history.counts=null;}
   if(variant==='empty'){history.items=[];history.counts={all:0,processing:0,completed:0,attention:0,saved:0};}
   if(variant==='processing'){params={filter:'processing'};history.filter='processing';history.items=[findFixture(2,'processing')];}
   if(variant==='attention'){params={filter:'attention'};history.filter='attention';history.items=[findFixture(3,'attention')];}
   if(variant==='error')history.error='Couldn’t refresh your Finds. Check your connection and try again.';
   if(variant==='signed-out')signedIn=false;
   const html=render(variant==='signed-out'?Dashboard:History);
   if(variant!=='signed-out')assert.equal(actions.filter(a=>/^(Processing|Completed|Review), /.test(a.accessibilityLabel??'')).length,3,'status controls never disappear during loading or empty states');
   if(variant==='loading')assert.ok(html.includes('Loading your Finds')&&!html.includes('Your next find starts here'));
   if(variant==='empty')assert.ok(html.includes('Your next find starts here'));
   if(variant==='error')assert.ok(html.includes('Try again')&&html.includes('A weekend'));
   if(variant==='signed-out'){
    save(`dashboard-signed-out-${theme}-${os}`,render(Dashboard,{},true));
    assert.ok(html.includes('Sign in')&&html.includes('Save what inspires you')&&!html.includes('A weekend'));
    for(const label of ['Choose a screenshot or photo to Find','Take a photo to Find']){
     actions.find(a=>a.accessibilityLabel===label).onPress();assert.deepEqual(navigation.at(-1),['push',{pathname:'/auth/sign-in',params:{intent:label.startsWith('Choose')?'FIND_PHOTO':'FIND_CAMERA'}}]);
    }
    actions.find(a=>a.accessibilityLabel==='Sign in').onPress();assert.deepEqual(navigation.at(-1),['push','/auth/sign-in']);
    actions.find(a=>a.accessibilityLabel==='Explore Mystash').onPress();assert.deepEqual(navigation.at(-1),['push','/(tabs)/search']);checks+=2;
   }
   checks++;
  }
  reset();params={filter:'processing'};history.filter='processing';history.items=[];history.counts.processing=0;save(`dashboard-processing-empty-${theme}-${os}`,render(History,{},true));
  const processingItem=findFixture(1,'processing'),attentionItem=findFixture(2,'attention'),completedItem=findFixture(3);
  for(const [items,expected] of [
   [[processingItem,attentionItem,completedItem],[processingItem,completedItem]],
   [[attentionItem,completedItem],[completedItem]],
   [[completedItem],[completedItem]],
   [[processingItem],[processingItem]],
   [[findFixture(4),completedItem,findFixture(5),findFixture(6)],[completedItem,findFixture(4),findFixture(5)]],
   [[processingItem,findFixture(2,'processing'),completedItem,findFixture(4)],[processingItem,findFixture(2,'processing'),completedItem]],
   [[processingItem,findFixture(2,'processing'),findFixture(3,'processing'),findFixture(4,'processing'),findFixture(5)],[processingItem,findFixture(2,'processing'),findFixture(3,'processing')]],
  ]){
   reset();history.items=items;history.counts.attention=items.includes(attentionItem)?1:0;
   render(Dashboard);
   assert.deepEqual(lists[0].data.map(item=>item.id),expected.map(item=>item.id));checks++;
  }
  reset();render(History);
  const toggle=actions.find(action=>action.accessibilityLabel==='Show source filters');
  assert.equal(toggle.accessibilityState.expanded,false);
  overrideStates=[{owner:'owner',source:'all'},false,null,false,true];actions=[];
  render(History);assert.ok(actions.find(action=>action.accessibilityLabel==='Hide source filters').accessibilityState.expanded);
  actions.find(action=>action.accessibilityLabel==='Images').onPress();
  assert.deepEqual(stateWrites.at(-1).value,{owner:'owner',source:'image'});checks+=3;
  reset();const live=findFixture(2,'processing');let activityOpens=0;let activityHtml=render(FindActivity,{item:live,owner:'owner',onOpen(){activityOpens++;},onRetry(){},busy:false,error:null});assert.equal(actions.find(a=>a.accessibilityState?.expanded!==undefined).accessibilityState.expanded,true);assert.ok(activityHtml.includes('Products: 2 found, still looking')&&activityHtml.includes('Places: 1 found')&&!activityHtml.includes('View Find'));actions.find(a=>a.accessibilityLabel?.startsWith('Open ')).onPress();assert.equal(activityOpens,1);assert.ok(activityHtml.includes('role="progressbar"'));
  reset();const done=findFixture(1);activityHtml=render(FindActivity,{item:done,owner:'owner',onOpen(){},onRetry(){},busy:false,error:null});assert.ok(!actions.some(a=>a.accessibilityState?.expanded!==undefined));assert.ok(!activityHtml.includes('View Find'));checks+=4;
  reset();activityHtml=render(FindActivity,{item:findFixture(3,'attention'),owner:'owner',onOpen(){},onRetry(){},busy:false,error:null});assert.ok(!actions.some(a=>a.accessibilityState?.expanded!==undefined));checks++;
  reset();const previewHtml=render(FindActivityPreviewRows,{rows:findActivityPreviews(findDetailFixture()),onOpen(){}});assert.ok(previewHtml.includes('Everyday camera')&&previewHtml.includes('Linen jacket')&&previewHtml.includes('Corner café'));assert.equal(actions.filter(a=>a.accessibilityLabel?.startsWith('View ')&&a.accessibilityLabel?.endsWith(' in Find')).length,3);checks+=2;
  reset();history.items=[findFixture(2,'processing'),...history.items];save(`dashboard-active-${theme}-${os}`,render(Dashboard,{},true));
  reset();clipboardReads=0;capture.input='';const sheetCapture={...capture,setInput:value=>apiCalls.push(['pasteInput',value]),submit:async()=>{apiCalls.push(['sheetSubmit']);}};
  let sheet=render(FindPasteSheet,{visible:true,owner:'owner',authLoading:false,capture:sheetCapture,onClose(){},onSignIn(){}});
  assert.equal(keyboardAvoiders.at(-1).behavior,'padding');assert.equal(keyboardAvoiders.at(-1).enabled,os==='ios');
  assert.equal(clipboardReads,0);assert.ok(!sheet.includes('Automatically saved to your Stash'));assert.ok(actions.find(a=>a.accessibilityLabel==='Find it ✨').disabled);
  actions.find(a=>a.accessibilityLabel==='Paste link from clipboard').onPress();await Promise.resolve();await Promise.resolve();assert.equal(clipboardReads,1);assert.deepEqual(apiCalls.at(-1),['pasteInput','https://example.com/item']);
  reset();sheetCapture.input='https://example.com/item';sheet=render(FindPasteSheet,{visible:true,owner:'owner',authLoading:false,capture:sheetCapture,onClose(){},onSignIn(){}});assert.ok(actions.some(a=>a.accessibilityLabel==='Paste link from clipboard'));assert.ok(sheet.includes('Paste link'));assert.equal(actions.find(a=>a.accessibilityLabel==='Find it ✨').disabled,false);actions.find(a=>a.accessibilityLabel==='Find it ✨').onPress({stopPropagation(){}});assert.deepEqual(apiCalls.at(-1),['sheetSubmit']);save(`paste-sheet-${theme}-${os}`,render(()=>React.createElement(React.Fragment,null,React.createElement(Dashboard),React.createElement(AppTabBar),React.createElement(FindPasteSheet,{visible:true,owner:'owner',authLoading:false,capture:sheetCapture,onClose(){},onSignIn(){}}))));checks+=5;
  if(theme==='titanium'&&os==='android'){clipboardSupported=false;cache.delete(path.join(root,'components/find/FindPasteSheet.tsx'));const LegacySheet=load(path.join(root,'components/find/FindPasteSheet')).FindPasteSheet;reset();sheetCapture.input='';render(LegacySheet,{visible:true,owner:'owner',authLoading:false,capture:sheetCapture,onClose(){},onSignIn(){}});assert.ok(!actions.some(a=>a.accessibilityLabel==='Paste link from clipboard'));clipboardSupported=true;checks++;}
  reset();params={findId:detail.data.id};
  let html=render(Detail,{},true);assert.ok(html.includes('Similar product'));assert.ok(html.includes('Restore to My Stash'));assert.ok(html.includes('Open original link'));assert.ok(actions.some(action=>action.accessibilityLabel==='Buying options, Everyday camera'));assert.ok(actions.some(action=>action.accessibilityLabel==='View product Everyday camera'));assert.ok(actions.some(action=>action.accessibilityLabel==='View Corner café on Google'));
  assert.ok(!actions.some(action=>/See (similar options|possible matches)|Refresh possible matches/.test(action.accessibilityLabel??'')));checks++;
  actions.find(action=>action.accessibilityLabel==='View product Everyday camera').onPress();const target=navigation.at(-1);assert.equal(target[0],'push');assert.ok(target[1].includes(detail.data.products[0].catalogProductId));
  actions.find(action=>action.accessibilityLabel==='View product Everyday camera image').onPress();assert.deepEqual(navigation.at(-1),target);
  actions.find(action=>action.accessibilityLabel==='Remove Everyday camera from My Stash').onPress();await Promise.resolve();assert.deepEqual(apiCalls.at(-1),['removeResult',detail.data.id,'products',detail.data.products[0].id,detail.data.products[0].identityKey]);
  checks+=4;save(`detail-${theme}-${os}`,html);
  reset();detail.data.products[0]={...detail.data.products[0],identityKey:null,catalogProductId:null,discoveredProductId:null,matchKind:'possible',saved:false,removed:false};params={findId:detail.data.id};
  html=render(Detail);assert.ok(html.includes('Possible match'));assert.ok(html.includes('Not automatically saved'));assert.ok(html.includes('possible matches'));assert.ok(!actions.some(a=>a.accessibilityLabel==='Buy now, Everyday camera'));save(`detail-possible-${theme}-${os}`,html);checks++;
  for(const width of [320,390])for(const scale of [1,2]){
   reset();dimensions={width,height:844,fontScale:scale,scale:1};params={findId:detail.data.id};
   detail.data.products=[{...detail.data.products[0],title:'Black mini dress',identityKey:null,catalogProductId:null,discoveredProductId:null,matchKind:'possible',saved:false,removed:false,discovery:{kind:'official_search',label:'Search ZARA',url:'https://www.zara.com/in/en/search?searchTerm=Black+mini+dress',query:'Black mini dress',country:'IN'}}];
   detail.data.places=[];detail.data.savedSuggestions=[];
   detail.data.outcome={...detail.data.outcome,category:'completed',result:'partial',products:'failed',extractionActive:false,foundProducts:0,foundPlaces:0,savedProducts:0,savedPlaces:0,discoveryProducts:1,stashSync:'complete'};
   html=render(Detail,{},true);assert.ok(html.includes('Brand identified')&&html.includes('Exact item not confirmed')&&html.includes('Search ZARA'));
   assert.ok(!actions.some(a=>/Buy now|View product Black|Remove Black/.test(a.accessibilityLabel??'')));
   actions.find(a=>a.accessibilityLabel==='Search ZARA, Black mini dress').onPress();await Promise.resolve();assert.equal(apiCalls.at(-1)[1],detail.data.products[0].discovery.url);
   save(`detail-discovery-${width}-${scale}-${theme}-${os}`,html);checks+=3;
   const googleUrl='https://www.google.com/search?q=Black+mini+dress';
   detail.data.products[0].discovery={kind:'google_search',label:'Search Google',url:googleUrl,query:'Black mini dress',country:'IN'};
   actions=[];render(Detail,{},true);
   const googleSearch=actions.find(a=>a.accessibilityLabel==='Search Google, Black mini dress');
   assert.match(googleSearch.accessibilityHint,/google\.com/i);
   googleSearch.onPress({stopPropagation(){}});await Promise.resolve();
   assert.equal(apiCalls.at(-1)[1],googleUrl);checks++;

  }
  dimensions={width:390,height:932,fontScale:1,scale:1};
  for(const variant of ['processing','delayed','partial','empty','save-pending','save-failure','error','missing']){
  reset();params={findId:detail.data.id};
   if(variant==='processing')detail.data.outcome={...findFixture(2,'processing').outcome};
   if(variant==='delayed')detail.data.outcome={...findFixture(2,'processing').outcome,delayed:true,category:'attention'};
   if(variant==='partial')detail.data.outcome={...findFixture(3,'attention').outcome};
   if(variant==='empty'){detail.data.outcome={...detail.data.outcome,result:'empty',foundProducts:0,foundPlaces:0,savedProducts:0,savedPlaces:0};detail.data.products=[];detail.data.places=[];detail.data.savedSuggestions=[];}
   if(variant==='save-failure')detail.data.outcome={...detail.data.outcome,stashSync:'failed',canRetrySaving:true};
   if(variant==='save-pending')detail.data.outcome={...detail.data.outcome,stashSync:'pending',canRetrySaving:true};
   if(variant==='error')detail.error='Couldn’t refresh this find.';
   if(variant==='missing'){detail.data=null;detail.error='This find is no longer available.';}
   html=render(Detail);
   if(variant==='delayed')assert.ok(html.includes('taking a little longer')&&!html.includes('Retry finding'));
   if(variant==='partial')assert.ok(html.includes('Some finds are here')&&html.includes('Retry finding'));
   if(variant==='save-failure')assert.ok(html.includes('Retry saving to My Stash'));
   if(variant==='save-pending')assert.ok(!html.includes('Retry saving to My Stash'));
   if(variant==='empty')assert.ok(html.includes('No products or places to show'));
   if(variant==='error')assert.ok(html.includes('Try again')&&html.includes('Everyday camera'));
   if(variant==='missing')assert.ok(!html.includes('Everyday camera'));
   else {
    const header=lists[0].ListHeaderComponent.props.children;
    assert.equal(header[0].props.style.borderWidth,undefined,'source header is editorial, without a card border');
    assert.equal(header[1].props.style.backgroundColor,undefined,'status uses an outline instead of a tinted fill');
    assert.equal(header[1].props.style.borderWidth,tokens.stroke.thin);
    const active=detail.data.outcome.extractionActive||detail.data.outcome.stashSync==='pending'||detail.data.outcome.result==='pending';
    assert.equal(html.includes('role="progressbar"'),active);
   }
   checks++;
  }
  for(const variant of ['input','busy','accepted','duplicate','queued','permission','error','signed-out']){
   reset();if(variant==='busy')capture.busy=true;if(variant==='accepted'||variant==='duplicate')capture.ack={id:findFixture().id,created:variant==='accepted'};
   if(variant==='error')capture.error='Offline: receipt could not be confirmed';if(variant==='signed-out')signedIn=false;
   if(variant==='queued')capture.ack={id:findFixture().id,created:true,local:true};
   imageResult=variant==='permission'?{queued:false,message:'Allow camera access to take a photo.',settings:true}:null;
   html=render(Capture,{},true);
   if(variant==='input')assert.ok(html.includes('Find from this link'));
   if(variant==='accepted')assert.ok(html.includes('Link received'));
   if(variant==='duplicate')assert.ok(html.includes('already in your Finds'));
   if(variant==='queued')assert.ok(html.includes('Link securely queued')&&html.includes('View your Finds'));
   if(variant==='permission')assert.ok(html.includes('Open Settings')&&html.includes('Allow camera access'));
   if(variant==='error')assert.ok(html.includes('https://example.com/product')&&html.includes('Check your connection and try again.'));
   if(variant==='signed-out')assert.ok(!html.includes('value="https://example.com/product"'));
   checks++;
   if(variant==='input')save(`capture-${theme}-${os}`,html);
  }
  reset();imageResult={queued:true,message:'Securely queued on this device. We’ll send it when you’re connected.',settings:false};
  html=render(Dashboard,{},true);
  assert.ok(!html.includes('Images on this device')&&!html.includes('On this device')&&!html.includes('Try sending pending')&&!html.includes('Securely queued on this device'));
  assert.ok(html.includes('Your activity')&&html.includes('Find history'));checks+=2;
  imageResult=null;
  reset();detail.data.sourceType='image';detail.data.sourceUrl=null;detail.data.privateMedia={state:'available',original:'/finds/fixture/media/original',thumbnail:'/finds/fixture/media/thumbnail'};params={findId:detail.data.id};html=render(Detail);
  assert.ok(html.includes('View original')&&!html.includes('Open original link'));assert.ok(images.some(image=>image.cachePolicy==='none'&&image.source.headers?.Authorization==='Bearer FIXTURE_PRIVATE_TOKEN'));checks+=2;
  assert.ok(html.includes('Find actions') && html.includes('Add a private note') && !html.includes('Remove capture from history'));
  reset();params={productId:'private-1'};
  overrideStates=[{id:'private-1',title:'Car Wash Shampoo',brand:'3M',observation:{attributes:[{attribute:'size',value:'500 ml'}]}},'ready',0,null,{kind:'search',label:'Search Google',url:'https://www.google.com/search?q=shampoo'}];
  html=render(SavedFindScreen);
  assert.ok(html.includes('Saved find actions') && html.includes('Car Wash Shampoo') && html.includes('500 ml'));
  assert.ok(html.includes('Exact product unconfirmed') && html.includes('Search Google'));
  assert.equal(actions.filter(action=>action.accessibilityLabel==='Back').length,1);
  assert.ok(images.some(image=>image.cachePolicy==='none' && image.source.uri.endsWith('/private-products/private-1/image')));
  save(`private-saved-find-${theme}-${os}`,html);checks+=5;
  overrideStates[4]={kind:'listings',importId:'source',listings:['store.example','shop.example'].map((merchant,index)=>({id:String(index),country:'IN',merchant,label:'View listing',qualification:'Check size at store'}))};
  html=render(SavedFindScreen);
  assert.ok(html.includes('Where to shop') && html.includes('store.example') && html.includes('shop.example') && !html.includes('Search Google'));checks++;
  reset();imageSupported=false;html=render(Dashboard,{},true);
  const unavailable=actions.filter(action=>action.accessibilityHint==='Requires image capture support');
  assert.equal(unavailable.length,2);assert.ok(unavailable.every(action=>action.disabled));
  assert.ok(!actions.find(action=>action.accessibilityLabel==='Paste a URL to Find').disabled);
  assert.ok(!actions.find(action=>action['aria-label']==='Find').disabled);
  if(theme==='titanium'&&os==='android')save('dashboard-unsupported-titanium-android',html);
  imageSupported=true;checks+=5;
  for(const state of ['pending','uploading','needs_auth','needs_review','accepted']){
   reset();overrideStates=[{owner:'owner',rows:[{id:'local',owner:'owner',origin:'gallery',state,importId:state==='accepted'?findFixture().id:undefined}]},null,false,5];html=render(PendingImageCaptures);
   assert.ok(html.includes('Images on this device'));assert.ok(!html.includes('Completed 1190'));if(state==='uploading')assert.ok(actions.filter(a=>a.accessibilityLabel==='Try sending pending images').every(a=>a.disabled));if(state==='accepted')assert.ok(html.includes('Open Find'));checks++;
  }
  reset();overrideStates=[{owner:'other',rows:[{id:'private',origin:'camera',state:'pending'}]},null,false,5];html=render(PendingImageCaptures);assert.ok(!html.includes('Camera photo'));checks++;
  dimensions={width:320,height:740,fontScale:1,scale:1};reset();detail.data.products[0].title='Professional wireless noise cancelling over ear headphones with long descriptive name';params={findId:detail.data.id};html=render(Detail,{},true);assert.ok(actions.some(action=>action.accessibilityLabel==='View product Professional wireless noise cancelling over ear headphones with long descriptive name'));save(`detail-narrow-${theme}-${os}`,html);checks++;
  dimensions={width:320,height:740,fontScale:1.7,scale:1};reset();params={findId:detail.data.id};html=render(Detail,{},true);assert.ok(html.includes('Restore to My Stash'));save(`detail-large-${theme}-${os}`,html);checks++;
  reset();html=render(Capture,{},true);assert.ok(html.includes('Find from this link'));save(`capture-large-${theme}-${os}`,html);checks++;
  for(const profileWidth of [320,360,414])for(const fontScale of [1,1.7]){
   dimensions={width:profileWidth,height:932,fontScale,scale:1};reset();
   const props={creator:{userId:'owner',username:'fixture',creatorStatus:'ACTIVE'},collections:[],saved:[],onEditPress(){},onSharePress(){},onPressCollection(){},onPressStat(){},onCreateCollection:()=>router.push('/(tabs)/create')};
   html=render(PersonalProfile,props);
   assert.ok(html.includes('Creator Studio')&&!html.includes('Discover creators fixture'));
   const toggle=actions.find(action=>action.accessibilityLabel==='Show creator suggestions');
   assert.ok(toggle);assert.equal(toggle.accessibilityState.expanded,false);
   const toggleStyle=web.StyleSheet.flatten(toggle.style({pressed:false}));
   assert.equal(toggleStyle.width,32);assert.equal(toggleStyle.height,32);
   assert.equal(toggleStyle.height+toggle.hitSlop.top+toggle.hitSlop.bottom,44);
   for(const label of ['Edit profile','Share profile']){
    const action=actions.find(a=>a.accessibilityLabel===label),style=web.StyleSheet.flatten(typeof action.style==='function'?action.style({pressed:false}):action.style);
    assert.equal(style.minHeight,32,'profile CTA keeps its original compact minimum');
    if(label==='Share profile') assert.equal(style.backgroundColor,tokens.color.primaryFill);
    assert.equal(style.minHeight+action.hitSlop.top+action.hitSlop.bottom,44);
   }
   assert.ok(actions.some(action=>action.accessibilityLabel==='Edit profile'));
   assert.ok(actions.some(action=>action.accessibilityLabel==='Share profile'));
   assert.equal(actions.find(action=>action.accessibilityLabel==='Collections').accessibilityState.selected,false);
   assert.equal(actions.find(action=>action.accessibilityLabel==='Saved').accessibilityState.selected,true);
   actions.find(action=>action.accessibilityLabel==='Creator Studio').onPress();assert.deepEqual(navigation.at(-1),['push','/(tabs)/create']);
   reset();overrideStates=[0,0,'collections',true];html=render(PersonalProfile,props);
   assert.ok(html.includes('Discover creators fixture'));
   assert.equal(actions.find(action=>action.accessibilityLabel==='Hide creator suggestions').accessibilityState.expanded,true);
   reset();overrideStates=[0,0,'saved',true];html=render(PersonalProfile,props);
   assert.ok(html.includes('Discover creators fixture'));
   assert.equal(actions.find(action=>action.accessibilityLabel==='Saved').accessibilityState.selected,true);
   checks+=10;
  }
 }
 reset();tokens=getThemeTokens('titanium');overrideStates=['https://fixture.invalid/broken.jpg'];render(FindImage,{url:'https://fixture.invalid/broken.jpg',cacheKey:'broken',style:{width:80,height:80}});assert.equal(images.length,0);checks++;
 for(const theme of ['titanium','nebula'])for(const os of ['android','ios'])for(const width of [320,360,414])for(const scale of [1,1.7]){
  tokens=getThemeTokens(theme);platform=os;native.Platform.OS=os;dimensions={width,height:844,fontScale:scale,scale:1};
  reset();let html=render(PrivacyScreen);assert.ok(html.includes('draft placeholder')&&html.includes('not the Mystash Privacy Policy'));
  reset();let searchTab=null;html=render(SearchResultsTabs,{selected:'collection',onSelect:value=>{searchTab=value;}});
  assert.ok(['Collections','Creators','Products'].every(label=>html.includes(label)));
  assert.equal(actions.filter(action=>action.accessibilityRole==='tab').length,3);
  assert.ok(actions.every(action=>web.StyleSheet.flatten(action.style).minHeight>=48));
  actions.find(action=>action.accessibilityLabel==='Products').onPress();assert.equal(searchTab,'product');
  reset();html=render(CreatorAnalyticsScreen);assert.ok(html.includes('Loading creator analytics'));
  const presets=[7,30,90].map(n=>actions.find(action=>action.accessibilityLabel===`Last ${n} days`));
  assert.ok(presets.every(Boolean));assert.ok(presets.every(action=>web.StyleSheet.flatten(typeof action.style==='function'?action.style({pressed:false}):action.style).minHeight>=44));
  assert.equal(actions.find(action=>action.accessibilityLabel==='Custom date range').accessibilityState.selected,false);
  // Exercise a populated report, including a real zero separated from a missing day.
  const metrics=Object.fromEntries(Object.keys(load(path.join(root,'src/ui/creatorReport')).METRIC_LABELS).map(name=>[name,null]));
  const report={current:{start:'2026-05-01',end:'2026-05-08',coveredDays:2,values:{...metrics,collection_opens:5}},
    changes:{...metrics,collection_opens:25},provisional:true,stale:false,refreshedAt:null,
    series:[0,null,5].map((value,i)=>({day:'2026-05-0'+(i+1),covered:value!==null,values:{...metrics,collection_opens:value}})),
    topCollections:[{id:'sample',title:'Studio example',opens:5,saves:0,requests:null}],
    topProducts:[{id:'product',namespace:'catalog',title:'Example product',impressions:1,requests:null}]};
  reset();overrideStates=[7,null,false,0,'collection_opens',{key:'owner:7:0',report},null];
  html=render(CreatorAnalyticsScreen);
  for(const label of ['Overview','+25%','Limited data','provisional','Studio example','Example product','Current totals','—'])
    assert.ok(html.includes(label),label);
  assert.ok(html.includes('partial coverage'));
  actions.find(action=>action.accessibilityLabel==='Shopping link requests').onPress();
  assert.ok(stateWrites.some(write=>write.value==='merchant_requests'));
  reset();overrideStates=[7,null,false,0,'merchant_requests',{key:'owner:7:0',report},null];
  html=render(CreatorAnalyticsScreen);assert.ok(html.includes('No measurements for this period'));
  reset();overrideStates=[7,null,false,1,'collection_opens',{key:'owner:7:0',report},null,0];
  html=render(CreatorAnalyticsScreen);
  assert.ok(html.includes('Studio example') && !html.includes('Loading creator analytics'));
  reset();overrideStates=[30,null,false,1,'collection_opens',{key:'owner:7:0',report},null,0];
  html=render(CreatorAnalyticsScreen);
  assert.ok(!html.includes('Studio example') && html.includes('Loading creator analytics'));
  reset();overrideStates=[7,null,false,1,'collection_opens',{key:'other:7:1',report},null,0];
  assert.ok(!render(CreatorAnalyticsScreen).includes('Studio example'));
  reset();overrideStates=[7,null,false,1,'collection_opens',{key:'owner:7:1',report},{owner:'owner',revision:1,value:null,error:'Offline'},0];
  html=render(CreatorAnalyticsScreen);
  assert.ok(html.includes('Studio example') && html.includes('Retry totals'));
  checks+=15;
  reset();overrideStates=[7,null,true,0,'collection_opens',null,null];html=render(CreatorAnalyticsScreen);
  assert.ok(html.includes('Choose dates'));assert.ok(actions.some(action=>action.accessibilityLabel==='Previous month'));
  assert.ok(actions.some(action=>action.accessibilityLabel==='Cancel'));
  checks+=10;
 }
 for(const theme of ['titanium','nebula'])for(const os of ['android','ios'])for(const width of [320,360,414])for(const scale of [1,1.7]){
  platform=os;native.Platform.OS=os;dimensions={width,height:844,fontScale:scale,scale:1};tokens=getThemeTokens(theme);reset();params={sourceId:'fixture-import'};
  const products=Array.from({length:4},(_,i)=>({kind:'product',result:{id:`source-product-${i}`,identityKey:`c:catalog-${i}`,title:`Source product ${i}`,imageUrl:null,catalogProductId:`catalog-${i}`,discoveredProductId:null,matchKind:'exact',saved:true,removed:false}}));
  const places=Array.from({length:3},(_,i)=>({kind:'place',result:{id:`source-place-${i}`,name:`Source place ${i}`,placeId:`place-${i}`,resolution:'resolved',locality:'Paris',city:null,saved:true,removed:false}}));
  overrideStates=[{owner:'owner',id:'fixture-import',items:[products[0],places[0],...products.slice(1),...places.slice(1)],cursor:'next',source:{...findFixture(),id:'fixture-import',title:'Fixture URL',sourceUrl:'https://www.youtube.com/watch?v=abcdefghijk',outcome:{...findFixture().outcome,savedProducts:4,savedPlaces:3}},places:[],lines:[],loaded:true,loading:false,refreshing:false,more:false,error:false,moreError:false},null,null];
  const html=render(SourceScreen);assert.ok(html.includes('Products (4)')&&html.includes('Places (3)')&&html.includes('Fixture URL'));
  assert.ok(html.includes('Source product 0')&&html.includes('Source place 2'));
  assert.equal(lists[0].data.filter(row=>row.kind==='products').flatMap(row=>row.items).length,4);
  assert.equal(lists[0].data.filter(row=>row.kind==='places').flatMap(row=>row.items).length,3);
  assert.ok(lists[0].onRefresh&&lists[0].onEndReached&&lists[0].ListFooterComponent);
  const productAction=actions.find(action=>action.accessibilityLabel?.includes('Source product 0')&&action.accessibilityLabel?.includes('Open product details'));
  assert.ok(productAction);productAction.onPress();assert.ok(navigation.at(-1)[1].includes('/product/catalog-0'));
  assert.ok(actions.some(action=>action.accessibilityLabel==='Search places, Source place 0'));
  assert.equal(actions.filter(action=>action.accessibilityLabel?.startsWith('Remove ')).length,7);
  const loaded=overrideStates[0];
  assert.ok(actions.some(action=>action.accessibilityLabel==='Back'), 'source page retains the standard TopBar back action');
  assert.match(fs.readFileSync(path.join(root,'app/_layout.tsx'),'utf8'), /name="stash\/source\/\[sourceId\]" options=\{\{ headerShown: false \}\}/);
  const removeAction=actions.find(action=>action.accessibilityLabel==='Remove Source product 0 from My Stash');
  assert.equal(removeAction.hitSlop,6);
  const removeStyle=removeAction.style({pressed:false});
  assert.equal(removeStyle.width,32);assert.equal(removeStyle.height,32);
  assert.equal(removeStyle.right,tokens.space.xs);
  const buy=actions.find(action=>action.accessibilityLabel==='Buy now, Source product 0');assert.ok(buy);buy.onPress({stopPropagation(){}});
  assert.equal(stateWrites.at(-1).index,1);assert.equal(stateWrites.at(-1).value.id,'catalog-0');
  let stopped=0;const play=actions.find(action=>action.accessibilityLabel==='Source video, Source product 0');
  assert.ok(play);play.onPress({stopPropagation(){stopped++;}});assert.equal(stopped,1);
  assert.equal(stateWrites.at(-1).index,2);assert.equal(stateWrites.at(-1).value[0].url,'https://www.youtube.com/watch?v=abcdefghijk');
  const header=actions.find(action=>action.accessibilityLabel==='Play source video, Fixture URL');assert.ok(header);header.onPress();
  assert.equal(stateWrites.at(-1).value[0].url,'https://www.youtube.com/watch?v=abcdefghijk');
  assert.ok(actions.some(action=>action.accessibilityLabel==='Source video, Source place 0'));
  actions.find(action=>action.accessibilityLabel==='Back').onPress();assert.deepEqual(navigation.at(-1),['replace','/(tabs)/stash']);
  if(width===360&&scale===1)save(`stash-source-${theme}-${os}`,html);
  checks+=9;
  reset();params={sourceId:'fixture-import'};overrideStates=[{...loaded,refreshing:true,error:true},null,null];const cached=render(SourceScreen);
  assert.ok(cached.includes('Couldn’t refresh')&&cached.includes('Source product 0'));assert.equal(lists[0].refreshing,true);
  reset();params={sourceId:'fixture-import'};overrideStates=[{...loaded,items:[],cursor:null,source:{...loaded.source,outcome:{...loaded.source.outcome,savedProducts:0,savedPlaces:0}}},null,null];
  assert.ok(render(SourceScreen).includes('No saved items remain'));
  for(const [captureOrigin,title] of [['camera','Camera photo'],['gallery','Gallery photo'],[null,'Saved photo']]){
    reset();params={sourceId:'fixture-import'};
    overrideStates=[{...loaded,source:{...loaded.source,sourceType:'image',sourceUrl:null,title:null,captureOrigin,createdAt:'2026-12-07T06:30:00Z'}},null,null];
    const photo=render(SourceScreen);
    assert.ok(photo.includes(title)&&photo.includes('Added ')&&photo.includes('2026'));
    assert.ok(photo.includes('View original'));
    checks+=2;
  }
  checks+=10;
 }
 function stashStates(tab,places=[],sources=[]) {
  return [dimensions.width,null,null,null,0,null,tab,{owner:'owner',text:''},{owner:'owner',text:''},null,{owner:'owner',category:null,query:'',items:places},null,'ready',null,false,null,{owner:'owner',items:sources}];
 }
 function openStashMenu(title) {
  const trigger=actions.find(a=>a.accessibilityLabel==='More actions for '+title);
  assert.ok(trigger);
  recordMenuTrigger=true;trigger.onPress({stopPropagation(){}});recordMenuTrigger=false;
  overrideStates[stateWrites.at(-1).index]=true;
  actions=[];render(StashScreen);
 }
 function invokeMenu(action) {
  action.onPress({stopPropagation(){}});
  if(platform==='ios')visibleModals.at(-1).onDismiss();
 }
 // Choosing a chip is local to the sheet until Show results is pressed.
 const {StashFilters}=load(path.join(root,'components/commerce/StashFilters'));
 for(const places of [false,true]){
  reset();let applied=[];
  const category=places?'Cafes':'Bags',props={places,categories:[{key:category,title:category}],selected:null,onApply:key=>applied.push(key)};
  overrideStates=[true,null];render(StashFilters,props);
  actions.find(a=>a.accessibilityLabel===category).onPress();
  assert.deepEqual(stateWrites.at(-1),{index:1,value:category});
  actions.find(a=>a.accessibilityLabel==='Close filters').onPress();assert.deepEqual(applied,[]);
  overrideStates=[true,category];actions=[];render(StashFilters,props);
  actions.find(a=>a.accessibilityLabel==='Show results').onPress({stopPropagation(){}});
  assert.deepEqual(applied,[category]);checks+=3;
 }
 // Render the actual Stash route under both tabs; the mixed rail is a single sibling above the tab content.
 for(const theme of ['titanium','nebula'])for(const os of ['android','ios'])for(const [width,height] of [[320,640],[360,800],[390,844],[412,915],[414,844],[432,960]])for(const fontScale of [1,2]){
  platform=os;native.Platform.OS=os;dimensions={width,height,fontScale,scale:1};tokens=getThemeTokens(theme);
  const product={id:'catalog-1',catalogProductId:'catalog-1',title:'Saved product',heroImage:null,galleryImages:[],verificationStatus:'UNRESOLVED',category:'Electronics'};
  stashCart={items:[{cartItemId:'save-1',productId:'catalog-1',catalogProductId:'catalog-1',product,addedAt:'2026-11-10T00:00:00Z',availability:'AVAILABLE',source:{userImportId:'import-1',contentSourceId:'content-1',surface:'USER_IMPORT'}}],itemCount:1,status:'ready',refresh:async()=>{},removeItem:async()=>{}};
  const place={kind:'resolved',id:'place-1',saveId:'place-save-1',name:'Saved place',category:'Cafe',localityLabel:'Paris',formattedAddress:null,image:null,destination:{kind:'google_search',query:'Saved place Paris',url:'https://www.google.com/search?q=Saved+place+Paris'},sourceVideo:{url:'https://www.youtube.com/watch?v=abcdefghijk',thumbnailUrl:null}};
  for(const tab of ['products','places']){
   reset();overrideStates=stashStates(tab,[place],[{...findFixture(),id:'import-1',sourceType:'youtube',contentSourceId:'content-1',sourceUrl:place.sourceVideo.url}]);
   const html=render(StashScreen);
   if(tab==='products'){
    const grid=lists.find(list=>list.numColumns);
    assert.equal(grid.numColumns,fontScale===2?1:2);
    assert.equal(Boolean(grid.columnWrapperStyle),grid.numColumns>1);
    checks+=2;
   }
   assert.equal(actions.filter(a=>a.accessibilityLabel?.startsWith('Saved from your Finds,')).length,1);
   assert.ok(html.indexOf('Saved from your Finds')<html.indexOf('Products'),'mixed sources precede the Product/Place tabs');
   assert.ok(!actions.some(a=>a.accessibilityLabel==='Electronics, 1 product'),'removed category shelf stays absent');
   const title=tab==='products'?'Saved product':'Saved place';
   assert.ok(html.includes('Search your Stash'));assert.ok(actions.some(a=>a.accessibilityLabel==='Filters'));
   assert.ok(!actions.some(a=>a.accessibilityLabel==='Remove'));
   actions.find(a=>a.accessibilityLabel==='Find more').onPress();
   assert.deepEqual(navigation.at(-1),['navigate','/(tabs)/find']);
   openStashMenu(title);
   assert.ok(actions.some(action=>action.accessibilityLabel==='Remove'));
   const play=actions.find(action=>action.accessibilityLabel==='Source video');assert.ok(play);
   invokeMenu(play);
   if(tab==='products')assert.ok(actions.some(action=>action.accessibilityLabel==='Buy now, Saved product'));
   if(output)save(`stash-${tab}-${theme}-${os}-${width}-${fontScale}`,html);
   checks+=5;
  }
 }
 // A photo-backed save opens its owned original, even when a product already has a cover.
 reset();
 overrideStates=stashStates('products',[],[{...findFixture(),id:'import-1',contentSourceId:'content-1',sourceType:'image',sourceUrl:null}]);
 render(StashScreen);
 openStashMenu('Saved product');
 const photoAction=actions.find(a=>a.accessibilityLabel==='Source image');
 assert.ok(photoAction);invokeMenu(photoAction);
 assert.deepEqual(stateWrites.at(-1).value,{owner:'owner',id:'import-1'});checks+=2;
 reset();overrideStates=stashStates('products');stashCart={...stashCart,items:stashCart.items.map(row=>({...row,source:{surface:'COLLECTION',collectionId:'collection-1'}}))};
 render(StashScreen);
 openStashMenu('Saved product');
 const reelAction=actions.find(a=>a.accessibilityLabel==='Source video');
 assert.ok(reelAction);invokeMenu(reelAction);
 assert.deepEqual(navigation.at(-1),['push','/reel/collection-1']);checks+=2;
 reset();
 const imageCapture={...findFixture(),id:'photo-import',contentSourceId:'photo-content',sourceType:'image',sourceUrl:null};
 const photoPlace={kind:'resolved',id:'cafe',saveId:'saved-cafe',name:'Photo cafe',source:{userImportId:imageCapture.id,contentSourceId:imageCapture.contentSourceId},destination:{kind:'google_search',query:'Photo cafe',url:'https://www.google.com/search?q=cafe'}};
 const privateFinding={id:'private-product',importId:imageCapture.id,title:'Private shoes',sourceType:'private_finding',imageUrl:null};
 for(const tab of ['products','places']){
  reset();fixtureFindings=[privateFinding];overrideStates=stashStates(tab,[photoPlace],[imageCapture]);
  render(StashScreen);
  const title=tab==='products'?privateFinding.title:photoPlace.name;
  openStashMenu(title);
  assert.ok(actions.some(a=>a.accessibilityLabel==='Remove'));
  const original=actions.find(a=>a.accessibilityLabel==='Source image');
  assert.ok(original);invokeMenu(original);
  assert.deepEqual(stateWrites.at(-1).value,{owner:'owner',id:imageCapture.id});checks+=3;
 }
 // Exercise actual capture and Stash transports with an injected existing-session boundary.
 process.env.EXPO_PUBLIC_MYSTASH_INGEST_URL='https://fixture.invalid';transportOwner='B';
 const {submitUserImport}=load(path.join(root,'src/services/userImportApi')),{fetchCart}=load(path.join(root,'src/services/cartApi'));
 await assert.rejects(()=>submitUserImport('https://example.com/product','A'));await assert.rejects(()=>fetchCart('A'));
 transportOwner='A';global.fetch=async()=>{transportOwner='B';return new Response(JSON.stringify({importId:findFixture().id,created:true}));};
 await assert.rejects(()=>submitUserImport('https://example.com/product','A'));
 transportOwner='A';global.fetch=async()=>{transportOwner='B';return new Response(JSON.stringify({items:[],itemCount:0}));};await assert.rejects(()=>fetchCart('A'));checks+=4;
 transportOwner='A';global.fetch=async(_url,init)=>{assert.ok(init.signal instanceof require('abort-controller').AbortSignal);return Response.json({importId:findFixture().id,created:true,items:[],itemCount:0});};
 assert.equal((await submitUserImport('https://example.com/product','A')).created,true);assert.equal((await fetchCart('A')).itemCount,0);
 const {removePlaceSave}=load(path.join(root,'src/services/placesApi'));
 let deletes=0;transportOwner='B';global.fetch=async()=>{deletes++;return new Response(null,{status:204});};
 await assert.rejects(()=>removePlaceSave('private-save','A'));assert.equal(deletes,0);
 transportOwner='A';global.fetch=async(url,init)=>{assert.equal(url,'https://fixture.invalid/places/save%2F1');assert.equal(init.method,'DELETE');assert.equal(init.headers.Authorization,'Bearer dummy');deletes++;return new Response(null,{status:204});};
 await removePlaceSave('save/1','A');assert.equal(deletes,1);
 global.fetch=async()=>{transportOwner='B';return new Response(null,{status:204});};await assert.rejects(()=>removePlaceSave('save','A'));
 transportOwner='A';global.fetch=async()=>new Response(null,{status:500});await assert.rejects(()=>removePlaceSave('save','A'));
 global.fetch=async()=>Response.json({created:true});checks+=8;
 const {shareRequest}=load(path.join(root,'src/services/shareReviewApi'));assert.equal((await shareRequest('/history')).created,true);checks+=3;
 console.log(JSON.stringify({passed:true,checks,themes:2,platformAdapters:2,widths:[320,360,390,412,414,430,432],largeTypeAdapter:true,nativeAbortPolyfill:true,nativeExecution:false,artifacts:output??null}));
}
main().finally(()=>{global.fetch=oldFetch;global.AbortController=oldAbort;}).catch(error=>{console.error(error);process.exitCode=1;});
