import assert from 'node:assert/strict'
import {setTimeout as wait} from 'node:timers/promises'
import fs from 'node:fs'
import path from 'node:path'
import {multiple} from './ide_batch.mjs'
import {folders} from './ide_folder.mjs'
import {videos} from './ide_video.mjs'
import {timeline} from './ide_timeline.mjs'
import {relocate} from './ide_relocate.mjs'
import {graphics} from './ide_graphics.mjs'
import {hud} from './ide_hud.mjs'
import {controls} from './ide_controls.mjs'
import {materials} from './ide_materials.mjs'
import {links} from './ide_links.mjs'
import {browser,navigate,contextChanged} from './chrome.mjs'

const [url,directory]=process.argv.slice(2)
await browser(false,async({call,script,errors,newPage})=>{
    for(const name of ['Page','Runtime','Log'])await call(name+'.enable')
    await call('Page.setDownloadBehavior',{behavior:'allow',downloadPath:directory})
    const evaluate=body=>script('(async()=>{'+body+'})()')
    const click=selector=>script('document.querySelector('+JSON.stringify(selector)+').click()')
    async function until(test,max=450){
        for(let i=0;i<max;i++){
            assert.deepEqual(errors,[])
            try{if(await script(test))return}catch(e){if(!contextChanged(e))throw e}
            await wait(100)
        }
        throw Error('Waiting for '+test+'\n'+(await script('document.body.innerText')).slice(-950))
    }
    const ready=async title=>{
        await until('document.body?.dataset.ready==="true" && document.querySelector("#title")?.textContent==='+JSON.stringify(title))
        await evaluate("window.core=await import('./core.js');window.app=core.state;window.api=core.act")
        await until('!!app.scene')
        console.log('Project ready',title)
    }
    const library=async()=>{
        await click('#project')
        await script("window.dispatchEvent(new Event('resize'))")
        assert(await script('!document.getElementById("popup").hidden'))
        await click('#popup [title="项目库 · 新建与导入"]')
        await until('!!document.querySelector("dialog.collection[open]")')
    }
    const name=async text=>{
        await until('!!document.querySelector("#modal[open] input")')
        await call('Input.insertText',{text})
        await navigate(call,()=>click('#modal [data-answer=yes]'))
        await ready(text)
    }
    await navigate(call,()=>call('Page.navigate',{url}))
    await ready('Meridian')
    await links({click,script,evaluate,until},false)
    await materials({script,evaluate,click,until})
    await library()
    await click('[data-new=scene]')
    await name('Gallery')
    assert.equal(await script('app.scene.model.backend'),'Wasm')
    await multiple({call,script,click,until,evaluate})
    assert(await evaluate("app.settings.preview=640;app.settings.output='auto';"+
        "return api.patch([{op:'add',entity:'Game',name:'Opal',kind:'sphere'}],'Opal')"))
    const count=await script('app.scene.model.triangles')
    await click('[data-side="debug"]')
    await evaluate('const select=document.querySelector("#debug-pane select");select.value="break";select.onchange();'+
        'const input=document.querySelector("#debug-pane input[type=text]");input.value="step:tick==3";input.oninput()')
    await click('#run')
    await until('app.stats?.paused&&Number(app.stats.frames)>0')
    assert.equal(await script('app.stats.renderer'),'wasm-rt')
    assert.equal(await script('Number(app.stats.triangles)'),count)
    await click('#stop')
    await until('app.tab.kind==="scene"')
    await click('#export')
    await click('#popup button[title="下载当前工程 · ZIP"]')
    const zip=path.join(directory,'Gallery.zip')
    for(let i=0;i<100&&!fs.existsSync(zip);i++)await wait(100)
    assert(fs.statSync(zip).size>1000)
    await library()
    await call('Page.setInterceptFileChooserDialog',{enabled:true})
    await click('[data-new=zip]')
    await until('!!document.getElementById("project-zip").onchange')
    const {root}=await call('DOM.getDocument')
    const {nodeId}=await call('DOM.querySelector',{nodeId:root.nodeId,selector:'#project-zip'})
    await call('DOM.setFileInputFiles',{nodeId,files:[zip]})
    await name('琥珀院')
    assert.equal(await script('app.scene.model.triangles'),count)
    assert(await script('app.scene.byName.has("Opal")'))
    await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,mobile:true,deviceScaleFactor:1})
    await library()
    assert(await script('document.getElementById("modal").scrollWidth<=document.getElementById("modal").clientWidth'))
    await click('.project-row:last-child [title="删除项目"]')
    await until('!!document.querySelector("#modal [data-answer=yes]")')
    await click('#modal [data-answer=yes]')
    await until('document.querySelectorAll(".project-row").length===2')
    await navigate(call,()=>click('#modal [data-project=""] button'))
    await ready('Meridian')
    assert(!await script('app.scene.byName.has("Opal")'))

    /** Run an edited graph and export it for the native SDK. */
    await call('Emulation.setDeviceMetricsOverride',{width:1280,height:880,mobile:false,deviceScaleFactor:1})
    await library()
    await click('[data-new=motion]')
    await name('Rehearsal')
    assert(await script('app.project.motion&&app.scene.path==="assets/Rehearsal.tnm"'))
    await timeline({click,evaluate,until,script,call})
    await videos({click,evaluate,until,script,directory})
    await controls({click,evaluate,until,script,call})
    await hud({click,evaluate,until,script,call})
    await graphics({click,evaluate,until,script,call})
    await evaluate('app.settings.output="auto";app.settings.preview=320;await api.open("assets/Courier.tnam","visual")')
    await until('app.tab.machine?.mesh?.clips.length===13')
    await relocate({script,evaluate,click,until,newPage})
    await click('[data-node="3"]')
    await click('[aria-label="设为入口状态"]')
    await until('app.tab.machine.data.entry==="Jump"')
    await click('[data-side="debug"]')
    await evaluate('const select=document.querySelector("#debug-pane select");select.value="break";select.onchange();'+
        'const input=document.querySelector("#debug-pane input[type=text]");input.value="animation:tick>=3";input.oninput()')
    await click('#run')
    await until('app.stats?.paused&&+app.stats.frames>0')
    const player='document.querySelector("#game iframe").contentDocument'
    const display=await script('((c)=>[c.width,c.height,c.dataset.rays,c.dataset.aa,c.dataset.filter,'+
        'c.dataset.strength,c.dataset.anisotropy])('+player+'.getElementById("tenon-game"))')
    assert.deepEqual(display,[480,270,'216','fxaa','warm','100','4'])
    assert.equal(await script(player+'.querySelector(".touch .primary")?.title'),'跳高')
    assert(await script(player+'.querySelector(".hints").textContent.includes("U跳跃")'))
    const hit=await script('app.samples.at(-1)')
    assert.deepEqual([hit.file,hit.line,hit.point,hit.tick,hit.values.state,hit.values.weight],
        ['game.bid',fs.readFileSync(new URL('../../templates/motion/game.bid',import.meta.url),'utf8')
            .split('\n').findIndex(s=>s.includes('trace.mark("animation"'))+1,'animation',3,'Jump',1])
    await click('#step')
    await until('app.samples.at(-1)?.tick===4')
    await click('#stop')
    await until('app.tab.kind==="motion"')
    await click('#export')
    await click('#popup button[title="下载当前工程 · ZIP"]')
    const sceneZip=path.join(directory,'Rehearsal.zip')
    for(let i=0;i<100&&!fs.existsSync(sceneZip);i++)await wait(100)
    assert(fs.statSync(sceneZip).size>400000)
    await folders({evaluate,script,click,until,library,name})
    assert.deepEqual(errors,[])
})
