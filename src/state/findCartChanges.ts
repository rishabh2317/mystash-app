import type {FindItem} from '../services/findClient';

// A newly visible row is a baseline. Only a changed saved-product count for
// the same Find is evidence that the cart changed. Explicit saves also notify
// CartContext through their existing mutation boundary.
export function findCartChanges(capacity=256){
  let owner:string|null=null;
  const seen=new Map<string,number>();
  return (account:string|null,items:FindItem[])=>{
    if(owner!==account){owner=account;seen.clear();}
    if(!account)return false;
    let changed=false;
    for(const item of items){
      const count=item.outcome.savedProducts,previous=seen.get(item.id);
      if(previous!==undefined&&previous!==count)changed=true;
      seen.delete(item.id);
      seen.set(item.id,count);
    }
    while(seen.size>capacity)seen.delete(seen.keys().next().value!);
    return changed;
  };
}
