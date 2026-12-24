import {shareWebLink} from '@/src/public-stash/shareWebLink';
import {publicStashUrl,type StashItem} from '@/src/services/publicStashApi';
export * from '@/src/public-stash/shopping';
export type EditorialTab='products'|'places';
export function itemPath(stash:string,tab:EditorialTab,item:StashItem,preview:boolean){
 return `/stash/${encodeURIComponent(stash)}/${tab==='products'?`products/${item.namespace==='catalog'?'catalog':'discovered'}/${encodeURIComponent(item.id)}`:`places/${encodeURIComponent(item.id)}`}${preview?'?preview=1':''}`;
}
export {publicStashTitle as collectionHeading} from '@/backend/src/public-stash/identity';
export async function shareCollection(id:string,title:string,share:((data:ShareData)=>Promise<void>)|undefined,copy:(text:string)=>Promise<void>){
 const url=publicStashUrl(id);
 const result=await shareWebLink(url,title,share,copy);
 return result==='shared'?'Shared.':result==='copied'?'Link copied.':result==='cancelled'?'':"Copy this link: "+url;
}
