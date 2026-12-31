import {join} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
import {softwareLayers} from './software_layers.mjs'
import {browser} from './chrome.mjs'
import {previewServer} from './preview-server.mjs'

/** Exercise actual released game directories, including parallel WebAssembly and HTTPS headers. */
const [base,...selected]=process.argv.slice(2)
const shots=process.env.TENON_EDITOR_SHOTS
const cases={
    meridian:[840,/Meridian .*3\/3 seals .*solved/],
    voyage:[1440,/Voyage .*won .*5\/5/],
    crossing:[1440,/Ember Crossing .*won .*6\/6/],
    lantern:[600,/Night Quay .*600 ticks .*7\/7 beacons .*time 312/],
    flux:[840,/Flux Core .*840 ticks .*9\/9 drones .*clock 711 .*hull 6 .*hits 36 .*peak 3 .*blocks 1 .*dodges 3/],
    relay:[840,/Arc Relay .*840 ticks .*9\/9 hoops .*race 673 .*transfers 2 .*in air 2/],
    counterform:[720,/Counterform .*720 ticks .*3\/3 poses .*12 moves/],
    motion:[300,/Rehearsal .*300 ticks/],
    beacon:[600,/Walk .*600 ticks .*8 waypoints/],
    optics:[360,/Afterglow .*360 ticks/],
    duet:[240,/Signal Yard .*playing .*2 players .*1 linked .*0 error/],
    cloister:[1440,/Cloister .*1440 ticks .*暮门.*visits [5-9]/],
    showcase:[1620,/Showcase .*9 \/ 9/]
}
const online=base.startsWith('https://')||base.startsWith('http://')
const offline=base.startsWith('file:')
if(offline)assert.equal(selected.length,1,'A standalone file runs exactly one game')
const gpu=process.env.TENON_TEST_RENDERER==='gpu'
for(const name of selected.length?selected:Object.keys(cases)){
    const [ticks,expected]=cases[name]
    const host=online||offline?null:await previewServer(join(base,name))
    const site=offline?base:host?.url||new URL(name==='meridian'?'play/':'play/'+name+'/',base).href
    try{
        await browser(gpu,async({call,script,errors})=>{
            for(const s of ['Page','Runtime','Log'])await call(s+'.enable')
            if(offline){
                await call('Network.enable')
                await call('Network.setBlockedURLs',{urls:['http://*','https://*']})
                await call('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0})
            }
            await call('Emulation.setDeviceMetricsOverride',{width:1000,height:640,deviceScaleFactor:1,mobile:false})
            const query=new URLSearchParams({ticks,stride:name==='cloister'?8:120,width:384,height:216,rays:192,
                demo:1,workers:gpu||offline?1:2,renderer:gpu?'gpu':'software',lang:'zh',fx:1})
            if(['crossing','voyage'].includes(name))query.set('intro','1')
            const started=Date.now()
            const reply=await call('Page.navigate',{url:site+'?'+query})
            if(reply.errorText)throw Error(reply.errorText)
            let data
            while(Date.now()-started<280000){
                assert.deepEqual(errors,[])
                data=await script('({...document.querySelector("#tenon-game")?.dataset})')
                if(data.state==='complete'||data.state==='error')break
                await wait(180)
            }
            console.log(name,JSON.stringify({ticks:data.ticks,workers:data.workers,frames:data.frames,
                renderer:data.renderer,elapsed:Date.now()-started,result:data.result}))
            if(!gpu&&data.state==='complete'){
                const layers=await softwareLayers(script)
                assert(layers[0][0]>20,'Missing scene '+name)
                console.log(name,'layers',JSON.stringify(layers))
            }
            if(shots){
                const pic=await call('Page.captureScreenshot',{format:'png'})
                await writeFile(join(shots,'gallery-'+name+'.png'),Buffer.from(pic.data,'base64'))
            }
            assert.equal(data.state,'complete',JSON.stringify(data))
            assert.match(data.result,expected)
            assert.equal(+data.ticks,ticks)
            assert.equal(data.renderer,gpu?'webgpu':'wasm-rt')
            if(offline){
                assert(await script('!!document.getElementById("tenon-licenses")'))
                assert.deepEqual(await script('performance.getEntriesByType("resource").map(e=>e.name).filter(x=>/^https?:/.test(x))'),[])
            }else if(!gpu)assert.equal(await script('crossOriginIsolated'),true)
        })
    }finally{host?.close()}
}
