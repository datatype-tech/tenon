import assert from 'node:assert/strict'
import {setTimeout as wait} from 'node:timers/promises'
import fs from 'node:fs'
import path from 'node:path'
import {browser} from './chrome.mjs'

const [url,directory]=process.argv.slice(2)
await browser(false,async({call,script,errors})=>{
    for(const name of ['Page','Runtime','Log'])await call(name+'.enable')
    await call('Page.setDownloadBehavior',{behavior:'allow',downloadPath:directory})
    const evaluate=body=>script('(async()=>{'+body+'})()')
    const click=selector=>script('document.querySelector('+JSON.stringify(selector)+').click()')
    async function until(test,max=450){
        for(let i=0;i<max;i++){
            assert.deepEqual(errors,[])
            try{if(await script(test))return}catch(e){if(!String(e).includes('context'))throw e}
            await wait(100)
        }
        throw Error('Waiting for '+test+'\n'+(await script('document.body.innerText')).slice(-950))
    }
    const ready=async title=>{
        await until('document.body?.dataset.ready==="true" && document.querySelector("#title")?.textContent==='+JSON.stringify(title))
        await evaluate("const core=await import('./core.js');window.app=core.state;window.api=core.act")
        await until('!!app.scene')
    }
    const library=async()=>{
        await click('#project')
        await click('#popup [title="项目库 · 新建与导入"]')
        await until('!!document.querySelector("dialog.collection[open]")')
    }
    const name=async text=>{
        await until('!!document.querySelector("#modal[open] input")')
        await call('Input.insertText',{text})
        await click('#modal [data-answer=yes]')
        await wait(400)
        await ready(text)
    }
    await call('Page.navigate',{url})
    await ready('Meridian')
    await library()
    await click('[data-new=scene]')
    await name('Gallery')
    assert.equal(await script('app.scene.model.backend'),'Wasm')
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
    await click('#modal [data-project=""] button')
    await wait(400)
    await ready('Meridian')
    assert(!await script('app.scene.byName.has("Opal")'))
})
