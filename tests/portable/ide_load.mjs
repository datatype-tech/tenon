/** Measure the first usable editor and the first project image in a cold browser. */
import assert from 'node:assert/strict'
import {setTimeout as delay} from 'node:timers/promises'
import {browser,navigate} from './chrome.mjs'

function observe(){
    performance.setResourceTimingBufferSize(2000)
    const times=window.times={}
    document.addEventListener('load',e=>{
        if(e.target?.id==='photo'&&e.target.naturalWidth)times.photo??=performance.now()
    },true)
    new MutationObserver((_,observer)=>{
        if(document.body?.dataset.ready==='true'){
            times.ready=performance.now()
            observer.disconnect()
        }
    }).observe(document,{attributes:true,attributeFilter:['data-ready'],subtree:true})
}

function metrics(){
    const items=performance.getEntriesByType('resource').filter(i=>i.name.startsWith(location.origin+'/'))
    const scripts=items.filter(i=>i.name.endsWith('.js'))
    const styles=items.filter(i=>i.name.endsWith('.css'))
    return {...window.times,files:items.length,bytes:items.reduce((sum,i)=>sum+i.transferSize,0),
        scripts:scripts.length,styles:styles.length,packed:scripts.some(i=>/\/shell-[a-f0-9]{64}\.js$/.test(i.name))}
}

async function measure(url){
    await browser(false,async({call,script,errors})=>{
        for(const name of ['Page','Runtime','Log','Network'])await call(name+'.enable')
        await call('Page.addScriptToEvaluateOnNewDocument',{source:'('+observe+')()'})
        await call('Network.emulateNetworkConditions',{offline:false,latency:45,downloadThroughput:5e6,uploadThroughput:1e6})
        await call('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false})
        await navigate(call,()=>call('Page.navigate',{url}))
        for(let i=0;i<900;i++){
            assert.deepEqual(errors,[])
            if(await script('!!window.times?.ready&&!!window.times.photo')){
                const data=await script('('+metrics+')()')
                assert.equal(await script('import("./core.js").then(m=>m.state.selected)'),'Statue')
                assert.equal(await script('import("./core.js").then(m=>!!m.state.scene.snapshot)'),true)
                if(data.packed){
                    assert.equal(data.styles,1)
                    assert(data.scripts<=3,'The editor shell unexpectedly loads additional modules')
                }
                console.log(JSON.stringify({url,...data}))
                return
            }
            await delay(100)
        }
        throw Error('No editor image '+JSON.stringify(await script('window.times'))+' '+
            (await script('document.body.innerText')).slice(-360))
    })
}
for(const url of process.argv.slice(2))await measure(url)
