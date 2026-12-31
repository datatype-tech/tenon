import assert from 'node:assert/strict'
import {setTimeout as delay} from 'node:timers/promises'
import {actor} from './ide_model.mjs'
import {browser,reload} from './chrome.mjs'

const [url]=process.argv.slice(2)
await browser(true,async({call,script,errors})=>{
    for(const name of ['Page','Runtime','Log'])await call(name+'.enable')
    const click=selector=>script('document.querySelector('+JSON.stringify(selector)+').click()')
    const evaluate=body=>script('(async()=>{'+body+'})()')
    async function until(test,max=600){
        for(let i=0;i<max;i++){
            assert.deepEqual(errors,[])
            if(await script(test))return
            await delay(100)
        }
        throw Error('Timed out waiting for '+test+'\n'+(await script('document.body.innerText')).slice(-1600))
    }
    async function ready(){
        await until('document.body?.dataset.ready==="true"')
        await evaluate("const core=await import('./core.js');window.app=core.state;window.api=core.act")
        await until('app.selected==="Statue"',1300)
    }
    await call('Emulation.setDeviceMetricsOverride',{width:1280,height:880,mobile:false,deviceScaleFactor:1})
    await call('Page.navigate',{url})
    await ready()
    assert(await script('app.scene.snapshot'))
    await click('[data-side="debug"]')
    await evaluate('const select=document.querySelector("#debug-pane select");select.value="break";select.onchange();'+
        'const input=document.querySelector("#debug-pane input[type=text]");input.value="step:tick==3";input.oninput()')
    async function play(){
        await evaluate('app.settings.output="webgpu"')
        await click('#run')
        await until('!!document.querySelector("#game iframe")&&app.stats?.renderer==="webgpu"&&app.stats.paused&&+app.stats.completed>0',1200)
        assert.equal(await script('app.samples.at(-1).tick'),3)
        const count=await script('Number(app.stats.triangles)')
        await click('#stop')
        await until('!document.querySelector("#game iframe")&&app.tab.kind==="scene"')
        return count
    }
    const baseline=await play()
    const initial=await script('app.scene.model.triangles')
    await evaluate('app.settings.preview=320;app.settings.viewport="wasm";window.original=app.scene.text')
    const add='return api.patch([{op:"add",kind:"sphere",entity:"Game",name:"Pearl"}],"Pearl")'
    assert(await evaluate(add),await script('app.issues'))
    const edited=await script('app.scene.model.triangles')
    assert(edited>initial)
    assert.equal(await script('app.scene.model.backend'),'Wasm')
    assert.equal(await script('app.selected'),'Pearl')
    assert(await script('app.scene.pixels.some(i=>app.scene.owners.get(i)?.name==="Statue")'))
    await click('#undo')
    await until('app.scene.text===original')
    assert.equal(await script('app.scene.model.triangles'),initial)
    await evaluate('app.settings.viewport="webgpu"')
    assert(await evaluate(add),await script('app.issues'))
    assert.equal(await script('app.scene.model.backend'),'WebGPU')
    assert.equal(await script('app.scene.model.triangles'),edited)
    assert(await evaluate('return api.ensureScene(app.tab,{photo:true,width:320})'))
    assert(await script('app.scene.pixels.some(i=>app.scene.owners.get(i)?.name==="Statue")'))
    /** The game script builds extra geometry. Only compare the delta at the same tick. */
    assert.equal((await play())-baseline,edited-initial)
    /** Reopen with a real user preference, including on GPU-less machines. */
    await evaluate("const {setting}=await import('./core.js');setting('settings',{viewport:'wasm',preview:640})")
    await reload(call,{ignoreCache:true})
    await ready()
    assert.equal(await script('app.scene.model.triangles'),edited)
    assert.equal(await script('app.scene.model.backend'),'Wasm')
    assert(await script('app.scene.byName.has("Pearl")&&!app.scene.snapshot'))
    await actor({call,evaluate,script,click,until},'Wasm')
})
