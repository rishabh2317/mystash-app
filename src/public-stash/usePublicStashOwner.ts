import {useCallback,useRef,useState} from 'react';
import {useFocusEffect} from 'expo-router';
import {useAuth} from '@/contexts/AuthContext';
import {publicStashClientEnabled,publicStashRequest,type StashSettings} from '@/src/services/publicStashApi';
export function usePublicStashOwner(headerOnly=false){
 const {user}=useAuth(),owner=user?.id,identity=useRef(owner);identity.current=owner;
 const revision=useRef(0);
 const [state,setState]=useState<{owner:string;settings:StashSettings}|null>(null),[error,setError]=useState<unknown>(null);
 const read=useCallback(async(full:boolean)=>{if(!owner||!publicStashClientEnabled())return;const request=++revision.current;try{const settings=await publicStashRequest<StashSettings>(full?'/public-stashes/me':'/public-stashes/me?header=1',{},owner);if(identity.current===owner&&revision.current===request){setState({owner,settings});setError(null);return settings;}}catch(e){if(identity.current===owner&&revision.current===request)setError(e);}},[owner]);
 const refresh=useCallback(()=>read(!headerOnly),[read,headerOnly]);
 const refreshAll=useCallback(()=>read(true),[read]);
 useFocusEffect(useCallback(()=>{void refresh();return()=>{};},[refresh]));
 const mutate=useCallback(async(path:string,body:object)=>{if(!owner||identity.current!==owner)throw Error('Account changed.');try{const settings=await publicStashRequest<StashSettings>(path,{method:'PUT',body:JSON.stringify(body)},owner);if(identity.current!==owner)throw Error('Account changed.');revision.current++;setState({owner,settings});setError(null);return settings;}catch(e){await refresh();throw e;}},[owner,refresh]);
 return {ownerId:owner,enabled:publicStashClientEnabled()&&!!owner,settings:state && state.owner===owner?state.settings:null,error,refresh,refreshAll,mutate};
}
export type PublicStashOwner=ReturnType<typeof usePublicStashOwner>;
