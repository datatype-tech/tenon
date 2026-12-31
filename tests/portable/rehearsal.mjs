import {readFileSync} from 'node:fs'
import {browser} from './chrome.mjs'
import {previewServer} from './preview-server.mjs'
import assert from 'node:assert/strict'
import {setTimeout as wait} from 'node:timers/promises'

const source=readFileSync(new URL('../../templates/motion/game.bid',import.meta.url),'utf8')
const line=1+source.split('\n').findIndex(s=>s.includes('trace.mark("animation"'))
const server = await previewServer(process.argv[2]);
try{
    const base = server.url;
    for(const [gpu,ticks] of [[false,120],[true,120],[false,260]]){
        if(gpu&&process.env.TENON_TEST_RENDERER!=='gpu')continue
        await browser(gpu,async({script,call,errors})=>{
            for(const name of ['Page','Runtime','Log'])await call(name+'.enable')
            const q='?width=640&height=360&rays=native&fx=2&aa=off&demo=1&save=0&no-audio=1'+
                '&ticks='+ticks+'&stride='+(ticks===260?65:120)+'&watch='+encodeURIComponent('animation:tick=='+ticks)
            const target=base+q+(gpu?'&renderer=gpu':'&renderer=software&workers=4')
            await call('Page.navigate',{url:target})
            for(let i=0;i<1200;i++){
                await wait(70)
                assert.deepEqual(errors,[])
                const d=await script('({...document.getElementById("tenon-game")?.dataset})')
                if(d.state==='error')throw Error(await script('document.body.innerText'))
                if(d.state!=='complete')continue
                const trace=await script('document.getElementById("script-values").textContent')
                console.log(d.renderer,d.workers,d.ticks,d.result,trace)
                assert.equal(+d.ticks,ticks)
                assert.equal(+d.scriptTick,ticks)
                assert.equal(+trace.match(/^animation\s+#\d+\s+game\.bid:(\d+)/)?.[1],line)
                if(ticks===260)assert.match(trace,/physics\s+1(\n|$)/)
                else{
                    assert.match(trace,/state\s+"Run"/)
                    assert.match(trace,/raise\s+1(\n|$)/)
                    assert.match(trace,/chosen\s+"Run"/)
                    assert.match(trace,/queries\s+20(\n|$)/)
                }
                if(gpu)assert.equal(d.renderer,'webgpu')
                else {assert.equal(d.renderer,'wasm-rt');assert.equal(+d.workers,4)}
                assert(await script('document.querySelector(".touch").textContent.includes("◇")'))
                return
            }
            throw Error('Rehearsal did not complete · '+await script('document.body.innerText'))
        })
    }
}finally{server.close()}
