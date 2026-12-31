/** Restore an optional read-only asset pack before any game code runs. Only the module
 * supplies offsets. Check the whole scatter plan before allowing any network writes.
 */
const limit=4*1024*1024;
export function unpackPlan(engine) {
    const memory=new Uint8Array(engine.memory.buffer);
    const start=engine.tenon_bundles()>>>0, base=engine.tenon_arena()>>>0;
    const index=memory.subarray(start,start+1024*1024+1);
    const length=index.indexOf(0);
    if(!start||!base||length<1)throw Error('Missing Tenon asset index');
    const [size,entries]=JSON.parse(new TextDecoder().decode(index.slice(0,length)));
    if(!Number.isSafeInteger(size)||size<=0||base+size>memory.length||!Array.isArray(entries)||!entries.length)
        throw Error('Invalid Tenon asset arena');
    const ranges=[],parts=new Map();
    for(const [key,bytes,spans] of entries){
        if(typeof key!=='string'||!/^[0-9a-f]{64}$/.test(key)||!Number.isSafeInteger(bytes)||
            bytes<=0||bytes>limit||!Array.isArray(spans))throw Error('Invalid Tenon asset block');
        let n=0;
        for(const [offset,count] of spans){
            if(!Number.isSafeInteger(offset)||offset<0||!Number.isSafeInteger(count)||count<=0||
                offset+count>size)throw Error('Tenon asset range outside arena');
            ranges.push([offset,count]);
            n+=count;
        }
        const item=parts.get(key)||{key,bytes,targets:[]};
        if(n!==bytes||item.bytes!==bytes)throw Error('Tenon asset length mismatch');
        item.targets.push(spans);
        parts.set(key,item);
    }
    let end=0;
    for(const [offset,count] of ranges.sort((a,b)=>a[0]-b[0])){
        if(offset<end)throw Error('Tenon asset ranges overlap');
        end=offset+count;
    }
    return {base,parts:Array.from(parts.values())};
}

async function read(item,signal,tick) {
    const {key,bytes}=item;
    const node=document.getElementById('tenon-block-'+key);
    const data=new Uint8Array(bytes);
    if(node) {
        const src=node.textContent;
        if(src.length!==Math.ceil(bytes/3)*4)throw Error('Invalid embedded Tenon asset size');
        let offset=0;
        for(let i=0;i<src.length;i+=65536){
            const chunk=atob(src.slice(i,i+65536));
            for(let j=0;j<chunk.length;j++)data[offset++]=chunk.charCodeAt(j);
        }
        if(offset!==bytes)throw Error('Short embedded Tenon asset');
        tick(bytes);
    } else {
        const prefix=document.querySelector('meta[name="tenon-bundles"]')?.content||'./pages/';
        if(!['./pages/','./bundles/','../bundles/'].includes(prefix))throw Error('Unknown Tenon asset route');
        const response=await fetch(new URL(prefix+key+'.tnb',import.meta.url),{signal,redirect:'error'});
        if(!response.ok||!response.body)throw Error('Tenon asset HTTP '+response.status);
        const reader=response.body.getReader();
        let received=0;
        try {
            for(;;) {
                const {value,done}=await reader.read();
                if(done)break;
                if(value.byteLength>bytes-received)throw Error('Oversized Tenon asset');
                data.set(value,received);
                received+=value.byteLength;
                tick(value.byteLength);
            }
        } finally {reader.releaseLock();}
        if(received!==bytes)throw Error('Incomplete Tenon asset');
    }
    if(!globalThis.crypto?.subtle)throw Error('Tenon shared assets require HTTPS or localhost');
    const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',data));
    const hex=digest.toHex?.()??Array.from(digest,b=>b.toString(16).padStart(2,'0')).join('');
    if(hex!==key)throw Error('Tenon asset checksum mismatch');
    node?.remove();
    return data;
}

/** Compile the same game with embedded or separately cached assets. Only the owner populates the arena. */
export async function hydrate(engine,status){
    if(!engine.tenon_bundles)return engine;
    const {base,parts}=unpackPlan(engine);
    const total=parts.reduce((n,p)=>n+p.bytes,0);
    const stop=new AbortController(), bar=document.querySelector('#status progress');
    const label=document.querySelector('#status span');
    const english=document.documentElement?.lang?.startsWith('en');
    let next=0,done=0,reported=-1;
    function tick(amount){
        done+=amount;
        if(bar)bar.value=done/total;
        const percent=Math.floor(20*done/total)*5;
        if(!label||percent===reported)return;
        reported=percent;
        if(percent===100)label.textContent=english?'Preparing scene…':'正在准备场景…';
        else label.textContent=(english?'Loading assets':'正在载入资源')+'  ·  '+percent+'%';
    }
    tick(0);
    async function load(){
        while(next<parts.length&&!stop.signal.aborted){
            const item=parts[next++];
            const data=await read(item,stop.signal,tick);
            const dest=new Uint8Array(engine.memory.buffer);
            for(const spans of item.targets){
                let pos=0;
                for(const [offset,size] of spans){
                    dest.set(data.subarray(pos,pos+size),base+offset);
                    pos+=size;
                }
            }
        }
    }
    try {
        await Promise.all(Array.from({length:Math.min(parts.length,4)},load));
    } catch(e) {stop.abort();throw e;}
    status.assetBlocks=parts.length;
    status.assetBytes=done;
    return engine;
}
