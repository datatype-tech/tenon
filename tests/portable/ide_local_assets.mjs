/** Native-backed visual tools keep authored data and IDs intact across languages. */
import assert from 'node:assert/strict'
import {setTimeout as wait} from 'node:timers/promises'
import {writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {browser,navigate} from './chrome.mjs'

const [url]=process.argv.slice(2)
const shots=process.env.TENON_EDITOR_SHOTS
await browser(false,async({call,script,errors})=>{
    for(const name of ['Page','Runtime','Log'])await call(name+'.enable')
    const evaluate=body=>script('(async()=>{'+body+'})()')
    const click=selector=>script('document.querySelector('+JSON.stringify(selector)+').click()')
    const resize=(width=1480,height=940)=>call('Emulation.setDeviceMetricsOverride',
        {width,height,mobile:width<500,deviceScaleFactor:1})
    async function until(test){
        for(let i=0;i<450;i++){
            assert.deepEqual(errors,[])
            if(await script(test))return
            await wait(90)
        }
        throw Error('Waiting for '+test+'\n'+(await script('document.body.innerText')).slice(-800))
    }
    async function open(name,test){
        await evaluate('await api.open('+JSON.stringify('assets/'+name)+',"visual")')
        await until(test)
        assert.equal(await script('app.tab.path'),'assets/'+name)
    }
    const untranslated=[]
    async function view(name,root='document.body'){
        await wait(240)
        const text=await script(root+'.innerText')
        const han=text.split('\n').filter(s=>/\p{Script=Han}/u.test(s))
        if(han.length)untranslated.push([name,han])
        console.log('Panel',name,JSON.stringify(han).slice(0,350))
        if(shots){
            const {data}=await call('Page.captureScreenshot',{format:'png'})
            await writeFile(join(shots,'Tenon-Editor-'+name+'.png'),Buffer.from(data,'base64'))
        }
        assert(await script('document.documentElement.scrollWidth<=innerWidth'),name)
        assert.deepEqual(errors,[])
    }
    await resize()
    await navigate(call,()=>call('Page.navigate',{url}))
    await until('document.documentElement.lang==="en"&&document.body?.dataset.ready==="true"')
    await evaluate("window.core=await import('./core.js');window.app=core.state;window.api=core.act")
    await until('!!app.scene')
    await open('Beacon.terrain.json','app.tab.land?.view&&document.querySelector(".land-input")?.width>100')
    await view('Terrain')
    await click('[data-land-item="scatter-0"]')
    await until('!!document.querySelector("[aria-label=\\"Edit scatter rules\\"]")')
    await click('[aria-label="Edit scatter rules"]')
    await until('!!document.querySelector("#modal.land-rules[open] [data-answer=apply]:enabled")')
    await click('#modal [data-preset="forest"]')
    await until('!!document.querySelector("#modal [data-rule]")')
    await view('Scatter')
    await resize(390,844)
    await view('Scatter-Mobile')
    await click('#modal [data-answer=""]')
    await resize()
    await open('Celadon.material.json','!!document.querySelector(".mat-file-graph")')
    await click('.mat-file-graph')
    await until('document.querySelectorAll(".paint-card").length===10')
    await until('!!document.querySelector(".paint-screen img[data-sample]")')
    await view('Material')
    await resize(390,844)
    await view('Material-Mobile')
    await click('.paint-window [aria-label="Close graph"]')
    await until('!document.querySelector(".paint-window")')
    await resize()
    await open('Gantry.physics.json','app.tab.ph?.samples&&document.querySelector(".ph-stage")?.dataset.ready==="true"')
    await view('Physics')
    await open('Arc.tnfx','app.tab.fx?.valid&&document.querySelector(".fx-stage")?.dataset.ready==="true"')
    await view('Effects')
    for(const key of ['rig','match']){
        await open('Courier.'+key+'.json','app.tab.'+key+'?.valid&&document.querySelector(".rig-stage")?.dataset.wanted==='+
            'document.querySelector(".rig-stage")?.dataset.serial&&!app.tab.'+key+'.preview.busy')
        await view(key==='rig'?'Rig':'Matching')
    }
    await open('Rehearsal.film.json','!!document.querySelector("#cut-processors")')
    const language='document.querySelector("select[name=film-lang]")'
    const captions='document.querySelector(".cut-rows").innerText'
    await until(language+'?.value==="en"&&'+captions+'.includes("First rehearsal")')
    for(const [lang,text] of [['zh','初次排练'],['en','First rehearsal']]){
        await evaluate('const field='+language+';field.value="'+lang+'";field.onchange()')
        await until(captions+'.includes('+JSON.stringify(text)+')')
    }
    await click('#cut-processors')
    await until('!!document.querySelector("#modal [data-insert=hall]")')
    await click('[data-insert=hall]')
    await view('Audio')
    await click('#modal [data-answer=""]')
    await open('Mezzanine.tnav','!!document.querySelector(".route-panel")?.shadowRoot?.getElementById("map")')
    await evaluate("window.nav=document.querySelector('.route-panel').shadowRoot")
    await until('nav.getElementById("status")?.dataset.state==="found"')
    assert.equal(await script('nav.getElementById("status").textContent'),'Reachable')
    await view('Navigation','nav.querySelector(".body")')
    await resize(390,844)
    await view('Navigation-Mobile','nav.querySelector(".body")')
    assert.deepEqual(untranslated,[])
    assert.equal(await script('core.modified().length'),0)
})
