import assert from 'node:assert/strict'
import {setTimeout as delay} from 'node:timers/promises'
import {browser} from './chrome.mjs'

/** Run against the static export. It has no preview server or native scene worker. */
const [url]=process.argv.slice(2)
await browser(true,async({call,script,errors})=>{
    for(const name of ['Page','Runtime','Log'])await call(name+'.enable')
    const click=selector=>script('document.querySelector('+JSON.stringify(selector)+').click()')
    const evaluate=body=>script('(async()=>{'+body+'})()')
    async function until(test,limit=500){
        for(let i=0;i<limit;i++){
            assert.deepEqual(errors,[])
            if(await script(test))return
            await delay(60)
        }
        throw Error('Timed out waiting for '+test+' '+(await script('document.body.innerText')).slice(-800))
    }
    await call('Page.navigate',{url})
    await until('document.body?.dataset.ready==="true"')
    await evaluate("const core=await import('./core.js');window.app=core.state;window.api=core.act;return true")
    await until('app.scene?.snapshot')
    await script('api.createEffect("assets");true')
    await until('document.querySelector("#modal[open] input")?.value==="assets/Sparks.tnfx"')
    await click('#modal [data-answer="yes"]')
    await until('app.tab?.fx?.valid')
    await script('app.tab.fx.seek(1.5);app.settings.viewport="wasm";true')
    await until('document.querySelector(".fx-stage").dataset.tick==="180"')
    const engines=process.env.TENON_TEST_RENDERER==='gpu'?['Wasm','WebGPU']:['Wasm']
    for(const backend of engines){
        await script('app.settings.viewport='+JSON.stringify(backend.toLowerCase()))
        await click('[aria-label="光追快照"]')
        await until('document.querySelector(".fx-result")?.naturalWidth===640',1000)
        const contrast=await script('(()=>{const c=document.createElement("canvas");c.width=640;c.height=360;'+
            'const ctx=c.getContext("2d");ctx.drawImage(document.querySelector(".fx-result"),0,0);'+
            'const pixels=ctx.getImageData(0,0,640,360).data;let count=0;'+
            'for(let k=0;k<pixels.length;k+=4)if(pixels[k]>150&&pixels[k]>pixels[k+2]+32)count++;return count})()')
        assert.equal(await script('document.querySelector(".fx-result").dataset.backend'),backend)
        assert(contrast>30,'No glowing particles in '+backend+' ray-traced frame')
        console.log(backend,'bright particles',contrast,'pixels')
        await click('.fx-result')
    }
    await evaluate('app.tab.fx.change(e=>{e.burst=17});await api.save(false,app.tab)')
    await until('app.tab.fx.valid&&app.tab.saved.includes("17")')
    await evaluate('const api=await import("./sample.js");const doc=await api.serve("api/document?path=assets/Sparks.tnfx");'+
        'if(JSON.parse(doc.text).emitters[0].burst!==17)throw Error("lost authored value")')
    assert.deepEqual(errors,[])
    console.log('Static editor particle authoring, Wasm preview and persistence OK')
})
