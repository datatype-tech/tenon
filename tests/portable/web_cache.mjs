import assert from 'node:assert/strict'
import {setTimeout as delay} from 'node:timers/promises'
import {browser,navigate} from './chrome.mjs'

const [site,previous]=process.argv.slice(2)
const query='?workers=3&ticks=2&stride=1&width=320&rays=128&fx=0&renderer=software&demo=1&no-audio=1'

/** Record when the actual game publishes its first frame, independent of the polling interval. */
function observe(){
    document.addEventListener('DOMContentLoaded',()=>{
        const game=document.querySelector('#tenon-game')
        window.times={}
        new MutationObserver(()=>{
            const d=game.dataset
            if(d.state==='running')times.running??=performance.now()
            if(+d.frames)times.first??=performance.now()
        }).observe(game,{attributes:true})
    })
}

/** Only corrupt a response in the test page. The origin and the browser's disk cache stay intact. */
function damage(){
    const network=window.fetch
    window.fetch=async(...args)=>{
        const response=await network(...args)
        if(!response.url.endsWith('.tnb')||window.damaged)return response
        window.damaged=true
        const bytes=new Uint8Array(await response.arrayBuffer())
        bytes[0]^=1
        return new Response(bytes)
    }
}

function resources(){
    const files=performance.getEntriesByType('resource')
    const blocks=files.filter(f=>f.name.endsWith('.tnb'))
    const shared=blocks.filter(f=>f.transferSize===0)
    const game=files.filter(f=>/\.(wasm|tnb)$/.test(f.name))
    return {...window.times,requests:files.length,bytes:files.reduce((sum,f)=>sum+f.transferSize,0),
        cached:shared.length,reused:shared.reduce((sum,f)=>sum+f.decodedBodySize,0),
        blocks:blocks.length,delivery:Math.round(Math.max(...game.map(f=>f.responseEnd)))}
}

async function visit({call,script,errors},base,game,bad=false){
    const url=new URL((game==='meridian'?'/play/':'/play/duet/')+query,base)
    await navigate(call,()=>call('Page.navigate',{url:url.href}))
    const end=Date.now()+120000
    while(Date.now()<end){
        const d=await script('({...document.querySelector("#tenon-game")?.dataset})')
        if(bad&&d.state==='error'){
            assert(await script('window.damaged&&!document.querySelector("#retry").hidden'))
            assert.match(await script('document.querySelector("#status").textContent'),/checksum mismatch/)
            assert.equal(+d.frames||0,0)
            assert.equal(errors.length,1)
            assert.match(errors.shift(),/Tenon asset checksum mismatch/)
            return
        }
        assert.deepEqual(errors,[])
        assert.notEqual(d.state,'error')
        if(d.state==='complete'){
            assert(!bad,'Corruption must prevent game startup')
            const data=await script('('+resources+')()')
            assert(data.first>0&&data.running>0&&data.delivery>0)
            if(base===site)assert.equal(data.blocks,+d.assetBlocks)
            console.log(JSON.stringify({base,game,...data}))
            return data
        }
        await delay(50)
    }
    throw Error('Startup timed out for '+url)
}

async function measure(base,check=false){
    await browser(false,async session=>{
        const {call}=session
        for(const n of ['Page','Runtime','Log','Network'])await call(n+'.enable')
        await call('Network.emulateNetworkConditions',{offline:false,latency:45,downloadThroughput:5e6,uploadThroughput:1e6})
        await call('Page.addScriptToEvaluateOnNewDocument',{source:'('+observe+')()'})
        const cold=await visit(session,base,'meridian')
        const next=await visit(session,base,'duet')
        const back=await visit(session,base,'meridian')
        if(base!==site)return
        assert(cold.blocks>0&&cold.cached===0)
        assert(next.cached>0&&next.reused>0)
        assert.equal(back.cached,cold.blocks)
        assert.equal(back.blocks,cold.blocks)
        if(check){
            await call('Page.addScriptToEvaluateOnNewDocument',{source:'('+damage+')()'})
            await visit(session,base,'meridian',true)
        }
    })
}

if(previous)await measure(previous)
await measure(site,true)
if(previous)for(const base of [site,previous,previous,site])await measure(base)
