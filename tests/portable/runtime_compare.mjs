import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {browser} from './chrome.mjs'
import {previewServer} from './preview-server.mjs'
import {softwareLayers} from './software_layers.mjs'

const [left,right,...args]=process.argv.slice(2)
const [ticks,stride,workers=1,rounds=1]=args.map(Number)
if(!left||!right||args.length>4||![ticks,stride,workers,rounds].every(Number.isSafeInteger)||
    ticks<60||ticks>100000||stride<1||ticks%stride||ticks/stride!==60||
    workers<1||workers>8||rounds<1||rounds>10){
    throw Error('Expected A B ticks stride [workers] [rounds] with exactly 60 output frames')
}
const params=new URLSearchParams({ticks,stride,width:448,height:252,rays:256,demo:1,
    workers,renderer:'software',lang:'zh',fx:1})

/** Installed before the engine loads. Record presentation times only, without pixel reads. */
function collect() {
    window.frameTimes=[]
    const prototype=CanvasRenderingContext2D.prototype
    const upload=prototype.putImageData
    prototype.putImageData=function(...args){
        const result=upload.apply(this,args)
        if(this.canvas.id==='tenon-game')window.frameTimes.push(performance.now())
        return result
    }
}

/** Exclude the first ten presentations from every pass. */
function stats(samples){
    const sorted=[...samples].sort((a,b)=>a-b)
    const at=q=>sorted[Math.ceil(sorted.length*q)-1]
    const middle=Math.floor(sorted.length/2)
    return {mean:sorted.reduce((a,b)=>a+b,0)/sorted.length,
        median:(sorted[middle]+sorted[sorted.length-1-middle])/2,p95:at(.95)}
}

async function run(root,tag){
    const server=await previewServer(resolve(root))
    let result
    try{
        await browser(false,async({call,script,errors})=>{
            for(const key of ['Runtime','Page','Log'])await call(key+'.enable')
            await call('Page.addScriptToEvaluateOnNewDocument',{source:'('+collect.toString()+')()'})
            const page=await call('Page.navigate',{url:server.url+'?'+params})
            if(page.errorText)throw Error(page.errorText)
            const until=Date.now()+240000
            let state
            do{
                await wait(150)
                assert.deepEqual(errors,[])
                state=await script('({...document.querySelector("#tenon-game")?.dataset})')
            }while(!['complete','error'].includes(state.state)&&Date.now()<until)
            assert.equal(state.state,'complete',JSON.stringify(state))
            assert.equal(state.renderer,'wasm-rt')
            assert.equal(+state.ticks,ticks)
            assert.equal(+state.workers,workers)
            assert.equal(+state.frames,60)
            const times=await script('window.frameTimes')
            assert.equal(times.length,60)
            const frames=times.slice(10).map((t,i)=>t-times[i+9])
            const layers=await softwareLayers(script)
            assert(layers[0][0]>20,'Missing or blank scene')
            assert.deepEqual(errors,[])
            result={tag,stats:stats(frames),result:state.result,layers}
        })
    }finally{server.close()}
    return result
}

/** Run each build at both ends of a pair. Neither build directory is ever modified. */
const trials=[]
for(let i=0;i<rounds;i++){
    for(const tag of i%2?'BAAB':'ABBA'){
        const pass=await run(tag==='A'?left:right,tag)
        if(trials.length){
            assert.equal(pass.result,trials[0].result)
            assert.deepEqual(pass.layers,trials[0].layers)
        }
        trials.push(pass)
        console.error(tag,pass.stats.mean.toFixed(3),'ms',pass.layers.map(p=>p[4]+' '+p[1].slice(0,12)).join(', '))
    }
}
const summary=tag=>stats(trials.filter(p=>p.tag===tag).map(p=>p.stats.mean))
const a=summary('A'),b=summary('B')
console.log(JSON.stringify({query:params.toString(),trials,a,b,percent:(b.median/a.median-1)*100},null,2))
