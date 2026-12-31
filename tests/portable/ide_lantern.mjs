/** Real browser edits, saves, source repair and replay on the static and local editor. */
import assert from 'node:assert/strict'
import {writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {browser,navigate,contextChanged} from './chrome.mjs'

const [site,mode,locale]=process.argv.slice(2)
const web=mode==='tour',en=locale==='en'
const target=web?site+'?template=lantern'+(en?'&lang=en':''):site
const output=process.env.TENON_EDITOR_SHOTS
await browser(false,async({call,script,errors})=>{
    const click=sel=>script('document.querySelector('+JSON.stringify(sel)+').click()')
    const evaluate=body=>script('(async()=>{'+body+'})()')
    const data=()=>script('JSON.parse(core.textOf(app.tab))')
    const button=id=>click('.lantern-editor [data-action="'+id+'"]')
    const resize=(width,height)=>call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<500})
    async function until(test,limit=500){
        for(let i=0;i<limit;i++){
            assert.deepEqual(errors,[])
            try{if(await script(test))return}catch(error){if(!contextChanged(error))throw error}
            await wait(65)
        }
        throw Error(test+'\n'+(await script('document.body.innerText')).slice(-1300))
    }
    async function shot(name){
        if(!output)return
        await wait(300)
        const {data}=await call('Page.captureScreenshot',{format:'png'})
        await writeFile(join(output,'Night-Quay-'+(web?'web':'local')+'-'+(en?'en':'zh')+'-'+name+'.png'),Buffer.from(data,'base64'))
    }
    async function open(url){
        await navigate(call,()=>call('Page.navigate',{url}))
        await until('document.body?.dataset.ready==="true"')
        await evaluate("window.core=await import('./core.js');window.app=core.state;window.edit=await import('./editor.js')")
        await until('app.tab.kind==="lantern"&&document.querySelectorAll(".quay-lamp").length===7')
    }
    for(const domain of ['Page','Runtime','Log'])await call(domain+'.enable')
    await resize(1480,920)
    await open(target)
    const original=await data()
    assert.equal(await script('document.querySelector(".quay-row h2").innerText'),en?'Beacon route':'港灯路线')
    assert.equal(await script('document.querySelector("[data-action=reset]").disabled'),true)
    await shot('original')
    await click('.quay-step[data-step="1"]')
    await click('.quay-lamp[data-dock="2"]')
    const custom=await data()
    assert.deepEqual(custom.route,[6,2,3,7,5,1,4])
    assert.deepEqual(custom.jumps,[true,false,false,true,false,true,true])
    await button('earlier')
    assert.deepEqual(await data(),original)
    await button('later')
    assert.deepEqual(await data(),custom)
    await button('height')
    assert.equal((await data()).jumps[1],true)
    await script('edit.undo()')
    await until('document.querySelector("[data-action=height]").getAttribute("aria-pressed")==="false"')
    assert.deepEqual(await data(),custom)
    await script('edit.undo(true)')
    await until('document.querySelector("[data-action=height]").getAttribute("aria-pressed")==="true"')
    const saved=await data()
    assert(await evaluate('return await core.act.save()'))
    await open(await script('location.href'))
    assert.deepEqual(await data(),saved)
    for(const width of [1440,980,766,390,320]){
        await resize(width,900)
        await wait(160)
        const layout=await script('Array.from(document.querySelectorAll(".quay-order"),b=>b.getBoundingClientRect().y)')
        assert.equal(layout.length,7)
        assert(Math.max(...layout)-Math.min(...layout)>38,'lamp heights must remain visible at '+width+'px')
        const overflow=await script('((e)=>e.scrollWidth-e.clientWidth)(document.querySelector(".lantern-editor"))')
        assert(overflow<=1,'overflow at '+width+'px: '+overflow)
        if(width===390||width===1440)await shot('custom-'+width)
    }
    await resize(1440,900)
    await evaluate('edit.change(app.tab,{changes:{from:0,to:app.tab.cm.doc.length,insert:"{}"}})')
    await until('!!document.querySelector(".lantern-editor [data-action=source]")')
    await button('source')
    await until('app.tab.mode==="source"')
    await script('edit.undo()')
    await click('#visual')
    await until('!!document.querySelector(".quay-lamp")')
    assert.deepEqual(await data(),saved)
    if(web){
        await button('try')
        await until('app.stats?.frames>0',1200)
        assert.equal(await script('document.querySelector("#game iframe").contentDocument.title'),'Night Quay · Tenon')
        await shot('play')
        await click('#stop')
        await until('!app.playing')
        await evaluate('await core.act.open("assets/tenon.lantern.json","visual")')
        await until('!!document.querySelector(".quay-lamp")')
    }
    await button('reset')
    assert.deepEqual(await data(),original)
    assert(await evaluate('return await core.act.save()'))
    assert.deepEqual(errors,[])
    console.log(mode,'Night Quay: route, jumps, history, persistence, source, responsive layout and reset OK')
})
