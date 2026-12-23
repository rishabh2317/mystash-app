import { METRICS } from '@/src/theme/tokens';
import React,{useEffect,useRef,useState} from 'react';
import {Alert,ScrollView,Switch,TextInput,View} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {Text} from '@/components/ui/Text';
import {ActionButton} from '@/components/ui/ActionButton';
import {useAuth} from '@/contexts/AuthContext';
import {useThemeMode} from '@/contexts/ThemeContext';
import {supabase} from '@/src/services/supabase';
import {newEventId} from '@/src/services/newEventId';
import defaults from '@/backend/config/mystash-tokens.json';

const initial={
  allowance:String(defaults.dailyAllowanceTokens),allowance_usd_micros:String(defaults.allowanceValueUsdMicros),
  refill_seconds:String(defaults.refillIntervalHours*3600),find_quote:String(defaults.findQuoteTokens),
  create_quote:String(defaults.createQuoteTokens),cache_fee:String(defaults.cacheOnlyTokens),
};
const labels:Record<keyof typeof initial,string>={
  allowance:'Tokens per refill',allowance_usd_micros:'Allowance value in microdollars (1 USD = 1,000,000)',
  refill_seconds:'Refill interval in seconds',find_quote:'Maximum Tokens per Find',create_quote:'Maximum Tokens per Create',cache_fee:'Cache-only charge',
};
type Grant={account:string;amount:number;reason:string;requestId:string};
class RequestRejected extends Error {}
async function mutate(owner:string,path:string,method:string,body:unknown){
  const {data}=await supabase.auth.getSession();
  if(data.session?.user.id!==owner)throw Error('Sign in again with your admin account.');
  const base=process.env.EXPO_PUBLIC_MYSTASH_INGEST_URL;
  if(!base?.startsWith('https://'))throw Error('Backend unavailable.');
  const response=await fetch(base.replace(/\/$/,'')+'/admin/tokens/'+path,{method,headers:{
    Authorization:'Bearer '+data.session.access_token,'Content-Type':'application/json'},body:JSON.stringify(body)});
  if(!response.ok){
    const failure=await response.json().catch(()=>null);
    const Failure=[400,403,409].includes(response.status)?RequestRejected:Error;
    throw new Failure(response.status===403?'Token admin access is required.':failure?.error??'Request failed. Please try again.');
  }
  return response.status===204?null:response.json();
}
export default function TokenAdmin(){
  const {user}=useAuth();
  return user?.app_metadata?.mystash_token_admin===true?<Controls key={user.id} owner={user.id}/>:<Text>Token admin access required.</Text>;
}
function Controls({owner}:{owner:string}){
  const {tokens}=useThemeMode();
  const [settings,setSettings]=useState(initial),[empty,setEmpty]=useState(true),[partial,setPartial]=useState(true);
  const [account,setAccount]=useState(owner),[policy,setPolicy]=useState(''),[enforce,setEnforce]=useState(false);
  const [amount,setAmount]=useState(''),[reason,setReason]=useState(''),[grant,setGrant]=useState<Grant|null>(null);
  const [ready,setReady]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
  const lock=useRef(false),storageKey='token-grant-pending:'+owner;
  useEffect(()=>{let active=true;AsyncStorage.getItem(storageKey).then(v=>{
    if(active){setGrant(v?JSON.parse(v):null);setReady(true);}
  }).catch(()=>{if(active)setMessage('Could not read pending top-ups. Reopen Settings and try again.');});return()=>{active=false;};},[storageKey]);
  const validAccount=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(account);
  const positive=(n:string)=>/^\d+$/.test(n)&&Number.isSafeInteger(Number(n))&&Number(n)>0;
  function confirm(title:string,detail:string,work:()=>Promise<string>){
    if(lock.current)return;
    Alert.alert(title,detail,[{text:'Cancel',style:'cancel'},{text:'Confirm',onPress:async()=>{
      if(lock.current)return;lock.current=true;setBusy(true);setMessage('');
      try{const result=await work();setMessage(result);Alert.alert('Completed',result);}
      catch(error){const msg=error instanceof Error?error.message:'Service unavailable';setMessage(msg);Alert.alert('Request unsuccessful',msg);}
      finally{lock.current=false;setBusy(false);}
    }}]);
  }
  const field=(label:string,value:string,update:(s:string)=>void,numeric=true)=><View key={label} style={{gap:METRICS.space.xxs}}>
    <Text>{label}</Text><TextInput accessibilityLabel={label} value={value} onChangeText={update} editable={!busy}
      autoCapitalize="none" autoCorrect={false} keyboardType={numeric?'number-pad':'default'}
      style={{color:tokens.color.text,borderColor:tokens.color.textMuted,borderWidth:1,borderRadius:METRICS.radius.sm,padding:METRICS.space.controlInset}}/>
  </View>;
  const toggle=(label:string,value:boolean,set:(v:boolean)=>void)=><View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between'}}>
    <Text>{label}</Text><Switch accessibilityLabel={label} disabled={busy} value={value} onValueChange={set}/></View>;
  return <ScrollView keyboardShouldPersistTaps="handled" style={{backgroundColor:tokens.color.canvas}} contentContainerStyle={{padding:METRICS.space.panelInset,gap:METRICS.space.sm,paddingBottom:80}}>
    {field('Recipient account UUID',account,s=>setAccount(s.trim()),false)}
    {field('Policy version to assign',policy,setPolicy)}
    {toggle('Enforce deductions on this account',enforce,setEnforce)}
    <ActionButton disabled={busy||!validAccount||!positive(policy)} label={enforce?'Assign enforced policy':'Assign shadow policy'}
      onPress={()=>confirm('Assign policy?',`Account ${account}\nPolicy ${policy} · ${enforce?'Real deductions':'Shadow only'}`,async()=>{
        await mutate(owner,'accounts/'+account,'PUT',{policy:Number(policy),mode:enforce?'enforce':'shadow'});return 'Policy assigned.';
      })}/>
    {field('Top-up amount in Tokens',amount,setAmount)}
    {field('Top-up reason',reason,setReason,false)}
    <ActionButton disabled={busy||!ready||(!grant&&(!validAccount||!positive(amount)||Number(amount)>1e9||!reason.trim()||reason.trim().length>500))}
      label={grant?'Retry pending top-up':'Top up account'} onPress={()=>{
        const g=grant??{account,amount:Number(amount),reason:reason.trim(),requestId:newEventId()};
        confirm('Confirm top-up',`${g.amount.toLocaleString()} Tokens to ${g.account}\n${g.reason}`,async()=>{
          await AsyncStorage.setItem(storageKey,JSON.stringify(g));setGrant(g);
          try {
            await mutate(owner,'accounts/'+g.account+'/grants','POST',{amount:g.amount,reason:g.reason,requestId:g.requestId});
          } catch (error) {
            if(error instanceof RequestRejected){await AsyncStorage.removeItem(storageKey);setGrant(null);}
            throw error;
          }
          await AsyncStorage.removeItem(storageKey);setGrant(null);setAmount('');setReason('');return 'Top-up recorded.';
        });
      }}/>
    <Text accessibilityRole="header">Create a policy version</Text>
    {(Object.keys(initial) as (keyof typeof initial)[]).map(k=>field(labels[k],settings[k],v=>setSettings(p=>({...p,[k]:v}))))}
    {toggle('Charge successful empty Finds',empty,setEmpty)}{toggle('Charge partial Finds',partial,setPartial)}
    <ActionButton disabled={busy||!Object.entries(settings).every(([k,v])=>positive(v)||(k==='cache_fee'&&v==='0'))}
      label="Create policy version" onPress={()=>confirm('Create policy version?','Existing accounts keep their assigned policy until reassigned.',async()=>{
        const result=await mutate(owner,'policies','POST',{...Object.fromEntries(Object.entries(settings).map(([k,v])=>[k,Number(v)])),charge_empty:empty,charge_partial:partial});
        setPolicy(String(result.version));return 'Created policy version '+result.version+'.';
      })}/>
    {message?<Text accessibilityLiveRegion="polite">{message}</Text>:null}
  </ScrollView>;
}
