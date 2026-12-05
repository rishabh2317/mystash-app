import {notifyFindReceived} from './findActivityEvents';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import { CryptoDigestAlgorithm, digest, randomUUID } from 'expo-crypto';
import NativeShare from '@/modules/mystash-share';
import type {PendingImage} from '@/modules/mystash-share';
import {nativeSharingEnabled,notifyPendingShares} from './nativeShare';
import {supabase} from './supabase';
import {isAuthEmailVerified} from '../auth/emailVerified';
import {createCaptureDelivery,type ImageOutbox} from './captureDelivery';
import {createCaptureTransport,decodeCaptureBytes} from './captureTransport';
// Expo Go can use the server directly during development. Offline capture still
// requires the encrypted native queue.
export const onlineExpoCapture = () => __DEV__ && Constants.executionEnvironment === ExecutionEnvironment.StoreClient;
export async function canCaptureImage() {
  return onlineExpoCapture() || (await captureCapabilities()).images;
}

export async function captureCapabilities(){
  if(!nativeSharingEnabled()||!NativeShare?.captureCapabilities)return{urls:false,images:false};
  try{const caps=await NativeShare.captureCapabilities();return{urls:caps.version===1&&caps.urls===true&&!!NativeShare.enqueueUrl,
    images:caps.version===1&&caps.images===true&&!!NativeShare.enqueueImage&&!!NativeShare.listImages&&!!NativeShare.imageBytes&&!!NativeShare.updateImage&&!!NativeShare.removeImage};}
  catch{return{urls:false,images:false};}
}
const decode=(value:PendingImage|string):PendingImage=>typeof value==='string'?JSON.parse(value):value;
export const imageOutbox:ImageOutbox={
  list:async owner=>NativeShare?.listImages?(await NativeShare.listImages(owner)).map(decode).sort((a,b)=>a.createdAt-b.createdAt):[],
  bytes:async(id,owner)=>{if(!NativeShare?.imageBytes)throw Error('Secure capture unavailable');return NativeShare.imageBytes(id,owner);},
  update:async(id,owner,patch)=>{if(!NativeShare?.updateImage)throw Error('Secure capture unavailable');await NativeShare.updateImage(id,owner,patch);},
  remove:async(id,owner)=>{if(!NativeShare?.removeImage)throw Error('Secure capture unavailable');await NativeShare.removeImage(id,owner);},
};
const transport=createCaptureTransport({base:()=>process.env.EXPO_PUBLIC_MYSTASH_INGEST_URL,storage:()=>process.env.EXPO_PUBLIC_SUPABASE_URL,fetch:(...args)=>fetch(...args),session:async()=>{
  const {data}=await supabase.auth.getSession();const s=data.session;return s&&isAuthEmailVerified(s.user)?{userId:s.user.id,accessToken:s.access_token}:null;
}});
export const captureDelivery=createCaptureDelivery(imageOutbox,transport,notifyPendingShares);
export async function enqueueFindUrl(url:string,owner:string){
  if(!NativeShare?.enqueueUrl)throw Error('Secure capture needs an updated Mystash installation.');
  const result=await NativeShare.enqueueUrl(url,owner);notifyPendingShares();return{captureId:result.id,created:true};
}
export async function enqueueFindImage(uri:string,origin:'camera'|'gallery',owner:string){
  if(!NativeShare?.enqueueImage)throw Error('Secure capture needs an updated Mystash installation.');
  const row=decode(await NativeShare.enqueueImage(uri,origin,owner));notifyPendingShares();void captureDelivery.pump();return row;
}
export async function retryImageCaptures(owner:string){
  // Native list checks the caller's current identity. State changes stay inside
  // the serialized drainer so a retry cannot downgrade a concurrent acceptance.
  await imageOutbox.list(owner);await captureDelivery.pump(true);
}

/** Send an already normalized image in one foreground operation, with no outbox. */
export async function submitExpoGoImage(base64: string, origin: PendingImage['origin'], owner: string, sameOwner: () => boolean) {
  if (!onlineExpoCapture()) throw Error('Online test capture requires Expo Go.');
  const bytes = decodeCaptureBytes(base64);
  const sha256 = [...new Uint8Array(await digest(CryptoDigestAlgorithm.SHA256, bytes))]
    .map(byte => byte.toString(16).padStart(2, '0')).join('');
  const row: PendingImage = {
    version: 1, id: randomUUID(), owner, origin, mime: 'image/jpeg', sha256, size: bytes.byteLength,
    state: 'pending', attempts: 0, createdAt: Date.now(), notBefore: 0,
  };
  if (!sameOwner()) throw Error('Account changed.');
  let receipt = await transport.initialize(row);
  const newUpload = !receipt.importId;
  if (!receipt.importId) {
    if (!sameOwner()) throw Error('Account changed.');
    await transport.upload(row, receipt, base64);
    if (!sameOwner()) throw Error('Account changed.');
    receipt = await transport.complete(receipt.uploadId, owner);
  }
  if (!sameOwner() || !receipt.importId) throw Error('Image acceptance was not confirmed.');
  notifyFindReceived({owner,id:receipt.importId,sourceType:'image',created:newUpload && receipt.state==='accepted'});
  notifyPendingShares();
  return { id: receipt.importId, submitted: true as const };
}
