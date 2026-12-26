// Batch overlapping, read-only quote lookups. No customer, order, or result cache.
// Each caller gets only the requested products, in its own first-seen order.
export function groupQuoteReads<T extends {slug:string}>(read:(slugs:string[])=>Promise<T[]>) {
  type Entry={slugs:string[];resolve:(products:T[])=>void;reject:(error:unknown)=>void};
  let batch:Entry[]=[];
  let count=0;
  let timer:ReturnType<typeof setTimeout>|undefined;
  function flush() {
    if(timer) clearTimeout(timer);
    timer=undefined;
    const items=batch;
    batch=[];
    count=0;
    if(!items.length)return;
    const unique=[...new Set(items.flatMap(x=>x.slugs))];
    void Promise.resolve().then(()=>read(unique)).then(products=>{
      const indexed=new Map(products.map(p=>[p.slug,p]));
      for(const item of items){
        const selected:T[]=[];
        for(const slug of item.slugs){
          const product=indexed.get(slug);
          if(product)selected.push(product);
        }
        item.resolve(selected);
      }
    }).catch(error=>{for(const item of items)item.reject(error)});
  }
  return (slugs:string[])=>{
    if(!slugs.length)return Promise.resolve<T[]>([]);
    if(slugs.length>160)return read(slugs);
    if(batch.length>=12||count+slugs.length>160)flush();
    return new Promise<T[]>((resolve,reject)=>{
      batch.push({slugs,resolve,reject});
      count+=slugs.length;
      timer??=setTimeout(flush,3);
    });
  };
}
