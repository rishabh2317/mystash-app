/** Merchant capabilities are data, independent of individual product/brand identities. */
export const MERCHANT_CAPABILITIES = [
  {host:'blinkit.com',country:'IN',types:['food','grocery','beauty','home'],path:/^\/prn\/[^/]+\/prid\/\d+\/?$/,slug:1,locationRequired:true},
  {host:'zepto.com',country:'IN',types:['food','grocery','beauty','home'],path:/^\/pn\/[^/]+\/pvid\/[a-z0-9-]+\/?$/i,slug:1,locationRequired:true},
  {host:'swiggy.com',country:'IN',types:['food','grocery'],path:/^\/stores\/instamart\/item\/[a-z0-9]+\/?$/i,slug:-1,locationRequired:true},
  {host:'bigbasket.com',country:'IN',types:['food','grocery','home'],path:/^\/pd\/\d+\/[^/]+\/?$/,slug:2,locationRequired:true},
  {host:'flipkart.com',country:'IN',types:['electronics','home','fashion'],path:/\/p\//,slug:0,locationRequired:false},
  {host:'myntra.com',country:'IN',types:['fashion'],path:/\/buy\/?$/,slug:-1,locationRequired:false},
  {host:'nykaa.com',country:'IN',types:['beauty'],path:/\/p\//,slug:0,locationRequired:false},
  {host:'croma.com',country:'IN',types:['electronics'],path:/\/p\//,slug:0,locationRequired:false},
] as const;
export function merchantCapability(raw:string){try{const u=new URL(raw);return MERCHANT_CAPABILITIES.find(m=>(u.hostname===m.host||u.hostname.endsWith('.'+m.host))&&m.path.test(u.pathname));}catch{return undefined;}}
export function merchantSearchQueries(query:string,country:string,type?:string|null):string[]{
  const kind=/\b(ice cream|grocery|groceries|food|snacks?|beverage|shampoo|detergent)\b/i.test(type??query)?'food':type;
  const matching=MERCHANT_CAPABILITIES.filter(m=>m.country===country&&m.types.some(t=>t===kind));
  return [...new Set(matching.map(m=>m.host))].slice(0,2).map(host=>`${query} site:${host}`);
}
