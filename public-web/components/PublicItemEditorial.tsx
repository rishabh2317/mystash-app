import { placeCredit } from '@/src/ui/placeCredit';
import React,{useCallback,useEffect,useRef,useState} from 'react';
import {useFocusEffect,useLocalSearchParams,useRouter,type Href} from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {useAuth} from '@/contexts/AuthContext';
import {publicStashRequest,type StashPlace} from '@/src/services/publicStashApi';
import {hydrateProductPage} from '@/src/services/productPageMap';
import type {ProductPageView} from '@/src/types/productPage';
import {productPagePriceLabel,productPagePricesFromLabel} from '@/src/ui/productPage';
import {SHOPPING_COUNTRY_OPTIONS} from '@/src/ui/settingsHub';
import {useStashMeasurement} from '@/src/public-stash/useStashMeasurement';
import {PublicAppActions} from '@/components/public-stash/PublicAppActions';
import {PublicPhoto} from './PublicStashEditorial';
import {resolveShopOption,publicShopOffers,publicShopPresentation,type ShopOptions} from './editorialActions';
import {BuyOptionsSheet} from './BuyOptionsSheet';
import './public-stash-editorial.css';

type Loaded={scope:string;page?:ProductPageView;place?:StashPlace;country?:string;error?:string};
function externalUrl(raw:string|null|undefined){try{const url=new URL(raw||'');return /^https?:$/.test(url.protocol)&&!url.username&&!url.password?url.href:null;}catch{return null;}}
function countryName(code:string){try{return new Intl.DisplayNames(['en'],{type:'region'}).of(code)||code;}catch{return code;}}
function ProductGallery({page}:{page:ProductPageView}){
 const images=[...new Set([page.heroImage,...page.galleryImages].filter((image):image is string=>!!image))];
 const [selected,setSelected]=useState(0),[failed,setFailed]=useState<string[]>([]),src=images[selected]||images[0];
 return <div className="stash-detail-gallery"><div className="stash-detail-image">{src&&!failed.includes(src)?<img src={src} alt={page.title} onError={()=>setFailed(old=>[...old,src])}/>:<span>Image unavailable</span>}</div>{images.length>1?<div className="stash-detail-thumbnails" aria-label="Product images">{images.map((image,index)=><button key={image} type="button" aria-label={`Show product image ${index+1}`} aria-pressed={selected===index} onClick={()=>setSelected(index)}><img src={image} alt="" onError={event=>{event.currentTarget.style.visibility='hidden';}}/></button>)}</div>:null}</div>;
}

/** Browser presentation only. Existing public membership, save and outbound APIs remain authoritative. */
export default function PublicItemEditorial(){
 const params=useLocalSearchParams<{publicId:string;productId?:string;placeId?:string;namespace?:string;preview?:string}>();
 const stash=String(params.publicId),id=String(params.productId??params.placeId),kind=params.productId?'product':'place',namespace=kind==='place'?'place':params.namespace==='catalog'?'catalog':'discovered',preview=params.preview==='1';
 const {user,loading:authLoading}=useAuth(),router=useRouter(),owner=user?.id,visitor=owner??'guest',locale=Intl.DateTimeFormat().resolvedOptions().locale;
 const [preference,setPreference]=useState<{visitor:string;country:string}|null>(null),[loaded,setLoaded]=useState<Loaded|null>(null);
 const [saveState,setSaveState]=useState<{scope:string;busy:boolean;saved:boolean;error?:string}|null>(null),[shopState,setShopState]=useState<{scope:string;busy:boolean;error?:string}|null>(null),[sheet,setSheet]=useState<{scope:string;options:ShopOptions}|null>(null);
 const country=preference?.visitor===visitor?preference.country:'',ready=preference?.visitor===visitor;
 const scope=`${stash}:${namespace}:${id}:${preview}:${visitor}:${country}`,current=loaded?.scope===scope?loaded:null,page=current?.page,place=current?.place;
 const account=useRef(owner),currentScope=useRef(scope),abort=useRef<AbortController|null>(null),shopAbort=useRef<AbortController|null>(null),savePending=useRef(false),shopPending=useRef(false),shopButton=useRef<HTMLButtonElement|null>(null),returnFocus=useRef(false);
 account.current=owner;currentScope.current=scope;
 const base=`/public-stashes/${encodeURIComponent(stash)}/${kind==='product'?`products/${namespace}/${encodeURIComponent(id)}`:`places/${encodeURIComponent(id)}`}`;
 const collection=`/stash/${encodeURIComponent(stash)}?tab=${kind==='product'?'products':'places'}${preview?'&preview=1':''}`;
 const path=`/stash/${encodeURIComponent(stash)}/${kind==='product'?`products/${namespace}/${encodeURIComponent(id)}`:`places/${encodeURIComponent(id)}`}`;
 const navigate=(event:React.MouseEvent<HTMLAnchorElement>,href:string)=>{if(!event.defaultPrevented&&event.button===0&&!event.metaKey&&!event.ctrlKey&&!event.shiftKey&&!event.altKey){event.preventDefault();router.push(href as Href);}};
 useEffect(()=>{let alive=true;void AsyncStorage.getItem(`mystash.publicStash.country.${visitor}`).catch(()=>null).then(value=>{if(alive)setPreference({visitor,country:value&&/^[A-Z]{2}$/.test(value)?value:''});});return()=>{alive=false;};},[visitor]);
 const load=useCallback(async()=>{
  if(!ready||authLoading)return;abort.current?.abort();const controller=new AbortController();abort.current=controller;
  try{if(kind==='product'){
   const raw=await publicStashRequest<ProductPageView & {commerceCountry?:string}>(`${base}/page?country=${encodeURIComponent(country)}&locale=${encodeURIComponent(locale)}${preview?'&preview=1':''}`,{signal:controller.signal});
   const next=hydrateProductPage(raw);if(!next)throw Error('Product unavailable');
   if(!controller.signal.aborted&&currentScope.current===scope)setLoaded({scope,page:next,country:raw.commerceCountry});
  }else{const next=await publicStashRequest<StashPlace>(`${base}${preview?'?preview=1':''}`,{signal:controller.signal});if(!controller.signal.aborted&&currentScope.current===scope)setLoaded({scope,place:next});}}
  catch{if(!controller.signal.aborted&&currentScope.current===scope)setLoaded({scope,error:'This item may be private or no longer available.'});}
 },[ready,authLoading,kind,base,country,locale,preview,scope]);
 useFocusEffect(useCallback(()=>{void load();return()=>{abort.current?.abort();shopAbort.current?.abort();shopPending.current=false;};},[load]));
 useEffect(()=>{const visible=()=>{if(document.visibilityState==='visible')void load();};document.addEventListener('visibilitychange',visible);window.addEventListener('pageshow',visible);return()=>{document.removeEventListener('visibilitychange',visible);window.removeEventListener('pageshow',visible);};},[load]);
 useEffect(()=>{shopAbort.current?.abort();shopPending.current=false;setSheet(null);setSaveState(null);setShopState(null);},[scope]);
 useEffect(()=>{if(!sheet&&returnFocus.current){returnFocus.current=false;shopButton.current?.focus();}},[sheet]);
 useStashMeasurement(page||place?stash:undefined,kind,id,namespace==='place'?undefined:namespace,preview);
 const saved=(saveState?.scope===scope&&saveState.saved)||!!(page??place)?.viewerSaved,saving=saveState?.scope===scope&&saveState.busy,shopping=shopState?.scope===scope&&shopState.busy;
 const save=async()=>{
  if(saved||savePending.current||preview||authLoading)return;
  if(!owner){router.push(`/stash/${encodeURIComponent(stash)}/sign-in?kind=${kind}&namespace=${namespace}&itemId=${encodeURIComponent(id)}` as Href);return;}
  savePending.current=true;setSaveState({scope,busy:true,saved:false});
  try{await publicStashRequest(`/public-stashes/${encodeURIComponent(stash)}/items/save`,{method:'POST',body:JSON.stringify({kind,namespace,itemId:id})},owner);if(account.current===owner&&currentScope.current===scope)setSaveState({scope,busy:false,saved:true});}
  catch{if(account.current===owner&&currentScope.current===scope)setSaveState({scope,busy:false,saved:false,error:'Couldn’t save this find. Please try again.'});}
  finally{savePending.current=false;}
 };
 const offers=page?publicShopOffers(page.offers):[],resolvedCountry=current?.country||country;
 const shop=async()=>{
  if(!page||shopPending.current||preview)return;shopPending.current=true;setShopState({scope,busy:true});const controller=new AbortController();shopAbort.current=controller;
  const options:ShopOptions={visitor,base,query:`country=${encodeURIComponent(resolvedCountry)}&locale=${encodeURIComponent(locale)}`,country:resolvedCountry,offers,discovery:!!page.discovery,presentation:publicShopPresentation(offers)};
  try{if(options.presentation==='sheet'){returnFocus.current=true;setSheet({scope,options});return;}
   const result=await resolveShopOption(options,options.presentation==='direct'?offers[0].id:undefined,controller.signal);
   if(!controller.signal.aborted&&currentScope.current===scope){if(result)window.location.assign(result.url);else setShopState({scope,busy:false,error:'No buying options are available yet.'});}
  }catch{if(!controller.signal.aborted&&currentScope.current===scope)setShopState({scope,busy:false,error:'Couldn’t open the store. Please try again.'});}
  finally{if(!controller.signal.aborted&&currentScope.current===scope){shopPending.current=false;setShopState(old=>old?.scope===scope?{...old,busy:false}:old);}}
 };
 const title=page?.title||place?.name||'',price=page?(productPagePricesFromLabel(offers.filter(offer=>!offer.variant||offer.variant.status==='matching'))||(!offers.length?productPagePriceLabel(page):null)):null;
 const credit=placeCredit(place?.provider);
 const maps=externalUrl(place?.mapsUrl),directions=place&&typeof place.latitude==='number'&&typeof place.longitude==='number'?`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${place.latitude},${place.longitude}`)}`:null;
 const activeSheet=sheet?.scope===scope?sheet.options:null;
 const actionArea=<><div className="stash-detail-actions">
  {kind==='product'&&!preview&&(offers.length>0||page?.discovery)?<button ref={shopButton} className="stash-detail-primary" type="button" disabled={shopping} onClick={()=>void shop()}>{shopping?'Opening…':offers.length>1?'Shop options':offers.length===1?'Shop now':'Find at a store'} <span aria-hidden="true">↗</span></button>:null}
  {kind==='place'&&(directions||maps)?<a className="stash-detail-primary" href={directions||maps!} target="_blank" rel="noreferrer">{directions?'Get directions':'Open in Maps'} <span aria-hidden="true">↗</span></a>:null}
  {!preview?<button type="button" className={kind==='product'&&!offers.length&&!page?.discovery?'stash-detail-primary':'stash-detail-secondary'} disabled={saved||saving||authLoading} onClick={()=>void save()}>{saved?'Saved to your Stash':saving?'Saving…':'Stash it'}{!saved&&!saving?<span aria-hidden="true">＋</span>:null}</button>:null}
 </div>{saveState?.scope===scope&&saveState.error?<p className="stash-detail-error" role="alert">{saveState.error}</p>:null}{shopState?.scope===scope&&shopState.error?<p className="stash-detail-error" role="alert">{shopState.error}</p>:null}<span className="stash-detail-sr" role="status">{saved?'Saved to your Stash':''}</span></>;
 return <main className="public-stash-web stash-item-web" aria-label={kind==='product'?'Product details':'Place details'}><div className="editorial-page-top"><a href="/" aria-label="Mystash home"><img src="/home/media/favicon-orb.png" alt=""/>mystash</a><a className="stash-back-link" href={collection} onClick={event=>navigate(event,collection)}>← Back to Stash</a></div>
  <article className="stash-detail-sheet" aria-busy={!current}>
   {preview?<p className="stash-preview-notice">Private preview</p>:null}
   {current?.error?<div className="editorial-empty" role="alert"><h1>Find unavailable</h1><p>{current.error}</p><button type="button" onClick={()=>void load()}>Try again</button></div>:!page&&!place?<div className="editorial-loading" role="status"><span/>Gathering the details…</div>:<>
    <div className="stash-detail-main">
     {page?<ProductGallery key={`${scope}:${page.productId}`} page={page}/>:place?<div className="stash-detail-place-photo"><PublicPhoto allowGoogle key={scope} stash={stash} preview={preview} item={{id,title:place.name,city:place.city,country:place.country}} href={maps||collection} navigate={maps?()=>{}:navigate}/></div>:null}
     <div className="stash-detail-copy"><p className="editorial-eyebrow">{kind==='product'?[page?.brand,page?.category].filter(Boolean).join(' · ')||'A good find':place?.category||'A place for your someday'}</p><h1>{title}</h1>
      {price?<p className="stash-detail-price">{price}</p>:null}
      {page?.description?<p className="stash-detail-description">{page.description}</p>:null}
      {credit?<a href={credit.url}>{credit.label}</a>:null}
      {place?<p className="stash-detail-description">{place.formattedAddress||[place.locality,place.city,place.region,place.country].filter(Boolean).join(', ')}</p>:null}
      {actionArea}
      {page?<div className="stash-detail-shopping-note">{offers.length||page.discovery?<p>Prices and availability are confirmed at the store.</p>:<p>No buying options are available for this find yet.</p>}<details className="stash-country"><summary>{resolvedCountry?`Shopping in ${countryName(resolvedCountry)}`:'Shopping region'} <span>Change</span></summary><label>Show stores for<select aria-label="Shopping country" value={country} onChange={event=>{const next=event.currentTarget.value;setPreference({visitor,country:next});void (next?AsyncStorage.setItem(`mystash.publicStash.country.${visitor}`,next):AsyncStorage.removeItem(`mystash.publicStash.country.${visitor}`)).catch(()=>{});}}><option value="">Automatic · profile or browser language</option>{country&&!SHOPPING_COUNTRY_OPTIONS.some(option=>option.code===country)?<option value={country}>{countryName(country)}</option>:null}{SHOPPING_COUNTRY_OPTIONS.map(option=><option key={option.code} value={option.code}>{option.label}</option>)}</select></label><p>Used for regional stores and prices. No location permission needed.</p></details></div>:null}
      {place?<div className="stash-detail-place-links">{maps&&directions?<a href={maps} target="_blank" rel="noreferrer">View on Google Maps ↗</a>:null}{!maps?<a href={`https://www.google.com/search?q=${encodeURIComponent([place.name,place.city,place.country].filter(Boolean).join(' '))}`} target="_blank" rel="noreferrer">More about this place ↗</a>:null}</div>:null}
     </div>
    </div>
    {page&&Object.keys(page.specifications).length?<details className="stash-detail-section"><summary>Details & materials</summary><dl>{Object.entries(page.specifications).map(([name,value])=><div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl></details>:null}
    {page?.reviews?<section className="stash-detail-section"><h2>What people are saying</h2>{page.reviews.overview?<p>{page.reviews.overview}</p>:null}{page.reviews.likes.length?<><h3>What people like</h3><ul>{page.reviews.likes.map((text,index)=><li key={index}>{text}</li>)}</ul></>:null}{page.reviews.concerns.length?<><h3>Worth knowing</h3><ul>{page.reviews.concerns.map((text,index)=><li key={index}>{text}</li>)}</ul></>:null}{page.reviews.sources.filter(source=>externalUrl(source.url)).map((source,index)=><a className="stash-detail-source" href={externalUrl(source.url)!} key={index} target="_blank" rel="noreferrer">{source.name} ↗</a>)}</section>:null}
    {page?.source&&externalUrl(page.source.url)?<section className="stash-detail-section"><h2>Found in the good stuff</h2><a className="stash-detail-source" href={externalUrl(page.source.url)!} target="_blank" rel="noreferrer">{page.source.title||page.source.label||'View original source'} ↗</a></section>:null}
    {page?.relatedMedia.some(media=>externalUrl(media.url))?<section className="stash-detail-section"><h2>A little more inspiration</h2>{page.relatedMedia.filter(media=>externalUrl(media.url)).map(media=><a className="stash-detail-source" key={media.id} href={externalUrl(media.url)!} target="_blank" rel="noreferrer">{media.title||media.label} ↗</a>)}</section>:null}
   </>}
  </article><footer className="editorial-bottom stash-detail-footer"><p>Good finds. All together.</p><PublicAppActions path={path}/></footer>
  {activeSheet&&page?<BuyOptionsSheet key={scope} item={{id,title:page.title,image:page.heroImage}} options={activeSheet} onClose={()=>setSheet(null)}/>:null}
 </main>;
}
