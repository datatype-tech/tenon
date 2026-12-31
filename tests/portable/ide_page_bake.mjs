import {setTimeout as wait} from 'node:timers/promises'
import {writeFile,readdir} from 'node:fs/promises'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {browser,navigate,reload} from './chrome.mjs'

/** The static editor must work with no native process or project data sent back to the server. */
const [url,downloads]=process.argv.slice(2)
await browser(false,async({call,script,errors})=>{
    for(const name of ['Page','Runtime','Log'])await call(name+'.enable')
    await call('Emulation.setDeviceMetricsOverride',{width:1440,height:936,mobile:false,deviceScaleFactor:1})
    await call('Page.setDownloadBehavior',{behavior:'allow',downloadPath:downloads})
    const page=new URL(url)
    page.searchParams.set('lang','en')
    const click=selector=>script('document.querySelector('+JSON.stringify(selector)+').click()')
    const evaluate=body=>script('(async()=>{'+body+'})()')
    const until=async test=>{
        for(let i=0;i<900;i++){
            assert.deepEqual(errors,[])
            if(await script(test))return
            await wait(100)
        }
        throw Error('Waiting for '+test+'\n'+(await script('document.body.innerText')).slice(-1024))
    }
    async function ready(){
        await until('document.body?.dataset.ready==="true"')
        await evaluate("window.core=await import('./core.js');window.app=core.state;window.api=core.act")
        await until('app.scene?.path==="assets/Atrium.tnm"')
        await evaluate("app.settings.viewport='wasm'")
    }
    async function shot(label){
        if(!process.env.TENON_EDITOR_SHOTS)return
        await wait(250)
        const {data}=await call('Page.captureScreenshot',{format:'png'})
        await writeFile(join(process.env.TENON_EDITOR_SHOTS,label+'.png'),Buffer.from(data,'base64'))
    }
    await navigate(call,()=>call('Page.navigate',{url:page.href}))
    await ready()
    await evaluate('await api.open("assets/marble_bust_01/marble_bust_01.gltf")')
    await until('!!document.querySelector(".bake-mesh")')
    await click('.bake-mesh')
    await until('!!document.querySelector(".bake-output")')
    assert.equal(await script('document.querySelector("#modal h2").textContent'),'Bake paged mesh')
    await evaluate('const f=document.querySelector(".bake-output");f.value="assets/Study.tvg";'+
        'f.dispatchEvent(new Event("input"))')
    await until('!!document.querySelector(".model-stage img")?.naturalWidth')
    await shot('tvg-bake-en')
    await click('[data-answer=bake]')
    await until('app.tab?.path==="assets/Study.tvg"&&!!document.querySelector(".tvg-engine")?.textContent')
    assert.equal(await evaluate('return (await api.sampleBytes("assets/Study.tvg")).length'),2143909)
    await click('.tvg-verify')
    await until('document.querySelector(".tvg-header .mono").textContent.includes("525")')
    await shot('tvg-offline')
    await click('.tvg-place')
    await until('app.scene?.nodes.some(n=>n.name==="Study"&&n.values.type==="paged")&&!app.scene.stale')
    assert(await evaluate('return await api.save(true)'))
    await click('#export')
    await click('#popup button[title*="Download project"]')
    for(let i=0;i<300;i++){
        if((await readdir(downloads)).some(f=>f.endsWith('.zip')))break
        await wait(100)
    }
    assert((await readdir(downloads)).some(f=>f.endsWith('.zip')))
    await reload(call)
    await ready()
    await until('app.scene.nodes.some(n=>n.name==="Study")')
    await evaluate('await api.open("assets/Study.tvg")')
    await until('!!document.querySelector(".tvg-engine")?.textContent')
    assert.deepEqual(errors,[])
    console.log('Wasm bake | fresh project, 525 pages, TVG verification, draft placement, ZIP and persistent reload passed')
})
