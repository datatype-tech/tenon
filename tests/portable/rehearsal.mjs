import {browser} from './chrome.mjs'
import {spawn} from 'node:child_process'
import assert from 'node:assert/strict'
import {setTimeout as wait} from 'node:timers/promises'
import {fileURLToPath} from 'node:url'

const tool=fileURLToPath(new URL('../../portable/serve.py',import.meta.url))
const server=spawn('python3',['-B',tool,process.argv[2],'--port','0'],{stdio:['ignore','pipe','ignore']})
process.on('exit',()=>server.kill())
try{
    const base=await new Promise((resolve,reject)=>{
        server.once('exit',()=>reject(new Error('Cannot serve packaged Rehearsal')))
        server.stdout.once('data',data=>resolve(String(data).trim().split(/\s+/).pop()))
    })
    for(const gpu of [false,true]){
        if(gpu&&process.env.TENON_TEST_RENDERER!=='gpu')continue
        await browser(gpu,async({script,call,errors})=>{
            for(const name of ['Page','Runtime','Log'])await call(name+'.enable')
            const q='?width=640&height=360&rays=native&fx=2&aa=off&demo=1&save=0&no-audio=1'+
                '&ticks=120&stride=120&watch='+encodeURIComponent('animation:tick==120')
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
                assert.equal(+d.ticks,120)
                assert.equal(+d.scriptTick,120)
                assert.match(trace,/^animation\s+#120\s+game\.bid:66/)
                assert.match(trace,/state\s+"Run"/)
                assert.match(trace,/raise\s+1(\n|$)/)
                if(gpu)assert.equal(d.renderer,'webgpu')
                else {assert.equal(d.renderer,'wasm-rt');assert.equal(+d.workers,4)}
                assert(await script('document.querySelector(".touch").textContent.includes("◇")'))
                return
            }
            throw Error('Rehearsal did not complete · '+await script('document.body.innerText'))
        })
    }
}finally{server.kill()}
