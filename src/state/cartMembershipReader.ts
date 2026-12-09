/** Coalesce visible product requests into bounded reads. Each reader belongs to
 * one account and revision. Limit retained results during long browsing sessions. */
export function createCartMembershipReader(read:(ids:string[])=>Promise<string[]>) {
  const cache = new Map<string,Promise<boolean>>();
  let pending = new Map<string,{resolve:(value:boolean)=>void;reject:(error:unknown)=>void}>();
  async function flush() {
    const batch=pending;
    pending=new Map();
    const ids=[...batch.keys()];
    for(let i=0;i<ids.length;i+=100) {
      const group=ids.slice(i,i+100);
      try {
        const present=new Set(await read(group));
        group.forEach(id=>batch.get(id)!.resolve(present.has(id)));
      } catch(error) {
        group.forEach(id=>{cache.delete(id);batch.get(id)!.reject(error);});
      }
    }
  }
  return (id:string) => {
    const existing=cache.get(id);
    if(existing) return existing;
    if(!pending.size) void Promise.resolve().then(flush);
    const result=new Promise<boolean>((resolve,reject)=>pending.set(id,{resolve,reject}));
    cache.set(id,result);
    void result.then(()=>{
      if(cache.size>512 && cache.get(id)===result) cache.delete(id);
    },()=>{});

    return result;
  };
}
