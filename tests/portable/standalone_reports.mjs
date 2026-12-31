/** Exercise the single-file reader without a server, including a real browser download. */
import assert from 'node:assert/strict'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {setTimeout as wait} from 'node:timers/promises'
import {inspectFrames,inspectPair} from './standalone_frames.mjs'
import {browser,navigate} from './chrome.mjs'

const [file,out,expected]=process.argv.slice(2)
const root=resolve(out)
await mkdir(root,{recursive:true})
await browser(false,async({call,script,errors})=>{
    const until=async exp=>{
        for(let i=0;i<100;i++){
            assert.deepEqual(errors,[])
            if(await script(exp))return
            await wait(80)
        }
        throw Error(exp+' '+await script('document.body.innerText.slice(-440)'))
    }
    const resize=(width,height)=>call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false})
    const click=selector=>script('document.querySelector('+JSON.stringify(selector)+').click()')
    const change=(sel,value)=>script('((el)=>{el.value='+JSON.stringify(value)+
        ';el.dispatchEvent(new Event("change"))})(document.querySelector('+JSON.stringify(sel)+'))')
    async function shot(name){
        await wait(120)
        assert.equal(await script('document.documentElement.scrollWidth>innerWidth'),false)
        const {data}=await call('Page.captureScreenshot',{format:'png'})
        await writeFile(join(root,name+'.png'),Buffer.from(data,'base64'))
    }
    await resize(1240,920)
    for(const area of ['Runtime','Log','Page'])await call(area+'.enable')
    await call('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:root})
    await navigate(call,()=>call('Page.navigate',{url:pathToFileURL(file).href}))
    await until('!!document.querySelector(".evidence-panel")')
    await shot('open')
    const device=await script('!document.getElementById("device").hidden')
    const times=await script('!document.getElementById("timings").hidden')
    if(expected){
        assert.equal(device,expected==='samples')
        assert.equal(times,expected==='samples')
    }
    if(device){
        await click('#device')
        await until('!!document.querySelector(".evidence-item")')
        await shot('devices')
    }
    if(times){
        await click('#timings')
        await until('!!document.querySelector(".budget-sheet")')
        await shot('timings')
        await change('.budget-target','90')
        await change('#locale','en')
        await until('document.querySelector(".budget-target")?.value==="90"')
        assert.equal(await script('document.documentElement.lang'),'en')
        await shot('english')
        const game=await script('document.querySelector(".budget-game").textContent.split(" · ")[0]')
        const path=join(root,'Tenon-'+game+'-90fps-budget.json')
        await click('.budget-export')
        let result
        for(let n=0;n<120&&!result;n++){
            await wait(60)
            try{result=JSON.parse(await readFile(path,'utf8'))}catch{}
        }
        assert.equal(result?.targetRenderFps,90)
        assert.equal(result.game,game)
        assert.equal(result.clock,'vkQueuePresentKHR')
        for(const group of result.groups){
            for(const run of group.runs){
                assert.equal(run.misses,run.overBudgetFrames.length)
                assert(run.overBudgetFrames.every(i=>i>=1&&i<=run.frames))
            }
        }
        await resize(375,812)
        await shot('mobile')
        await change('#locale','zh')
        await until('document.querySelector(".budget-target")?.value==="90"')
        await resize(320,720)
        await shot('narrow')
    }
    const controls={call,script,until,click,change,resize,shot,root}
    if(process.argv.length>5)await inspectFrames(controls,process.argv.slice(5,7),Number(process.argv[7]))
    if(process.argv.length>8)await inspectPair(controls,process.argv.slice(8,10),Number(process.argv[7]))
    assert.equal(await script('performance.getEntriesByType("resource").filter(i=>/^https?:/.test(i.name)).length'),0)
    assert.deepEqual(errors,[])
    console.log('Local report reader OK',JSON.stringify({device,times}))
})
