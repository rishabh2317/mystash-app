/** Deletion is a separate operation from retiring extraction bytes. */
export type MediaDependency = {role:'master'|'preview'|'frame';activeJob:boolean;retryable:boolean;referenced:boolean;keepOriginal:boolean;completedAt:number|null;capabilityUntil:number|null};
export function retentionDecision(asset:MediaDependency,now=Date.now()):'retain'|'eligible' {
 if(asset.activeJob||asset.retryable||asset.keepOriginal||asset.referenced||!asset.completedAt||
   (asset.capabilityUntil??0)>now)return 'retain';
 return now-asset.completedAt>=7*86400000?'eligible':'retain';
}
export type DurableImageRef={assetId:string;revision:number;role:MediaDependency['role']};
