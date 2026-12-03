import {useEffect} from 'react';
import {AppState, Platform} from 'react-native';

export function usePublicStashRefresh(load:()=>Promise<void>) {
  useEffect(()=>{
    const subscription=AppState.addEventListener('change',state=>{if(state==='active') void load();});
    if(Platform.OS!=='web' || typeof window==='undefined') return ()=>subscription.remove();
    const onVisible=()=>{if(document.visibilityState==='visible') void load();};
    const onPageShow=()=>{void load();};
    document.addEventListener('visibilitychange',onVisible);
    window.addEventListener('pageshow',onPageShow);
    return ()=>{
      subscription.remove();
      document.removeEventListener('visibilitychange',onVisible);
      window.removeEventListener('pageshow',onPageShow);
    };
  },[load]);
}
