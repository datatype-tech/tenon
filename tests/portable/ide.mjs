// Exercise CodeMirror, in-memory drafts, engine picks and the isolated debug player together.
import assert from 'node:assert/strict'
import {setTimeout as wait} from 'node:timers/promises'
import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {browser} from './chrome.mjs'
import {transform} from './ide_transform.mjs'
import {authoring} from './ide_scene.mjs'

const [url,mode,assetFolder,project]=process.argv.slice(2)
await browser(mode==='player',async({call,script,errors})=>{
    for(const name of ['Page','Runtime','Log'])await call(name+'.enable')
    const size=(width,height,mobile=false)=>call('Emulation.setDeviceMetricsOverride',{width,height,mobile,deviceScaleFactor:1})
    const evaluate=body=>script('(async()=>{'+body+'})()')
    const click=selector=>script('document.querySelector('+JSON.stringify(selector)+').click()')
    async function until(test,max=450){
        for(let i=0;i<max;i++){
            assert.deepEqual(errors,[])
            if(await script(test))return
            await wait(100)
        }
        throw Error('Timed out waiting for '+test+'\n'+(await script('document.body.innerText')).slice(-1600))
    }
    async function ready(){
        await until('document.body?.dataset.ready==="true"')
        await evaluate("const core=await import('./core.js');window.app=core.state;window.api=core.act;"+
            "window.edit=await import('./editor.js');window.cm=await import('./vendor.js')")
    }
    await size(1500,960)
    await call('Page.navigate',{url})
    await ready()
    await until('app.selected==="Statue" && app.scene?.model.triangles>50000')
    if(mode==='player') {
        await click('[data-side="debug"]')
        await evaluate('const select=document.querySelector("#debug-pane select");select.value="break";select.onchange();'+
            'const input=document.querySelector("#debug-pane input[type=text]");input.value="step:tick==3";input.oninput()')
        await click('#run')
        await until('app.stats?.renderer==="webgpu"&&app.stats.paused&&+app.stats.completed>0',1200)
        assert.notEqual(await script('new URL(document.querySelector("#game iframe").src).origin'),new URL(url).origin)
        assert.equal(await script('app.samples.at(-1).tick'),3)
        const gameURL=await script('document.querySelector("#game iframe").src')
        const frame=Number(await script('app.stats.frames'))
        await click('#step')
        await until('Number(app.stats.frames)==='+String(frame+1))
        assert(await script('app.stats.paused'))
        await click('#pause')
        await until('!app.stats.paused')
        await click('#stop')
        await until('!document.querySelector("#game iframe")&&app.tab.kind==="scene"')
        // This temporary project has already built its game. The scene viewer
        // must continue to work with a broken script, without touching that build.
        const path=join(project,'main.bid'),previous=await readFile(path)
        const game=join(project,'build','web','game.wasm'),binary=await readFile(game)
        try{
            await writeFile(path,'var main( => THIS DOES NOT COMPILE')
            await writeFile(join(project,'tenon.web.html'),'invalid template')
            for(const type of ['keyDown','keyUp'])await call('Input.dispatchKeyEvent',{type,key:'F5',code:'F5',modifiers:2})
            await until('app.playing&&app.stats?.renderer==="webgpu"&&app.stats.paused&&+app.stats.completed>0',1800)
            assert.equal(await script('app.job.level'),'assets/Atrium.tnm')
            assert.equal(await script('+app.stats.triangles'),await script('app.scene.model.triangles'))
            assert.equal(await script('app.samples.at(-1).tick'),3)
            assert.notEqual(await script('document.querySelector("#game iframe").src'),gameURL)
            assert.deepEqual(await readFile(game),binary)
            await click('#stop')
            await until('app.tab.kind==="scene"')
        }finally{await writeFile(path,previous)}
        return
    }
    await transform({call,script,click,until})
    const point=await script('(()=>{const b=document.querySelector("#asset-list").getBoundingClientRect();return {x:b.x+30,y:b.y+30}})()')
    const data={items:[],files:[assetFolder],dragOperationsMask:1}
    for(const type of ['dragEnter','dragOver','drop'])await call('Input.dispatchDragEvent',{type,...point,data})
    await until('document.getElementById("modal").open')
    await click('[data-answer="yes"]')
    await until("app.files.has('assets/Sculpture/marble_bust_01.gltf')")
    await until("app.graph?.edges.filter(e=>e.from==='assets/Sculpture/marble_bust_01.gltf').length===4")
    await authoring({call,script,evaluate,click,until})
    const panel='[name="rot.1"]'
    const field=value=>evaluate("const e=document.querySelector("+JSON.stringify(panel)+");e.value="+value+
        ";e.dispatchEvent(new Event('input'))")
    const open=path=>evaluate("await api.open("+JSON.stringify(path)+",'source');edit.codeView().focus()")
    await evaluate('window.level=app.tab;window.original=level.saved')
    await field(37)
    assert(await script('!!document.querySelector(".tab.active.dirty")'))
    await evaluate('api.select("Game")')
    assert(await script('!document.querySelector(".property-apply").hidden'))
    await open("game/meridian.bid")
    assert(await evaluate("return api.save(false)"))
    assert(await script('level.saved===original'))
    await click('#save')
    await until('level.saved!==original && !level.fields?.size')
    await click('.tab[data-path="assets/Atrium.tnm"]')
    await until('app.scene.byName.get("Statue").properties.rot[1]===37')
    await click('#undo')
    await until('app.scene.byName.get("Statue").properties.rot[1]===18')
    await click('#save')
    await until('level.saved===original')
    await evaluate("api.select('Statue')")
    await field(42)
    await open('main.bid')
    await until("(async()=>{const d=await import('./drafts.js');return (await d.recover(level.path))?.fields?.get('Statue')?.rot[1]===42})()")
    // A dirty session deliberately shows the native leave-page confirmation.
    const timer=setInterval(()=>call('Page.handleJavaScriptDialog',{accept:true}).catch(()=>{}),120)
    try {
        await call('Page.reload')
        await wait(300)
        await until('typeof window.level==="undefined"')
    }finally{clearInterval(timer)}
    await ready()
    await click('.tab[data-path="assets/Atrium.tnm"]')
    await until('document.querySelector('+JSON.stringify(panel)+')?.value==="42"')
    await click('.property-apply button')
    await until('!document.querySelector(".tab.active.dirty")')
    await open("game/meridian.bid")
    await until('!!app.sources["game/alignment.bid"]')
    assert(await script("document.querySelectorAll('.cm-line span').length>10"))
    const source=await script("app.tab.saved")
    await until('!!app.sdk["$sdk/guides/bid-api.md"]')
    await evaluate("const t=app.tab;edit.change(t,{selection:{anchor:t.saved.indexOf('write_error')+12}})")
    await until("document.querySelector('.signature .argument')?.innerText==='str'")
    await evaluate("const a=await import('./assistance.js');a.definition(app.tab.saved.indexOf('write_error')+2)")
    await until("app.tab.path==='$sdk/guides/bid-api.md'")
    assert.equal(await script("app.tab.cm.doc.lineAt(app.tab.cm.selection.main.head).text"),'write_error(str) → bool')
    await open('game/meridian.bid')
    await evaluate("const t=app.tab,pos=t.saved.indexOf('state.step('),code='print(std.math.min(1, 2)); ';"+
        "edit.change(t,{changes:{from:pos,insert:code},selection:{anchor:pos+code.indexOf('2')}})")
    await until("document.querySelectorAll('.signature code').length===2")
    assert(await script("document.querySelector('.signature .argument')?.previousSibling?.textContent===', '"))
    await evaluate('edit.undo()')
    await evaluate("const t=app.tab;edit.change(t,{selection:{anchor:t.saved.indexOf('Alignment()')+2}})")
    for(const type of ['keyDown','keyUp'])await call('Input.dispatchKeyEvent',{type,key:'F12',code:'F12',windowsVirtualKeyCode:123})
    await until("app.tab.path==='game/alignment.bid'")
    await open("game/meridian.bid")
    await evaluate("const t=app.tab,p=t.saved.indexOf('state.step(')+6;edit.change(t,{selection:{anchor:p}});cm.startCompletion(edit.codeView())")
    await until("document.querySelector('.cm-tooltip-autocomplete')?.innerText.includes('step')")
    await evaluate("const t=app.tab;edit.change(t,{changes:{from:t.saved.indexOf('state.step('),insert:'print(\"错误 🔍\"); undefinedFn(); '}})")
    await click('[data-dock="problems"]')
    await until("!!document.querySelector('.problem.error')")
    await click('.problem.error')
    await until("app.tab.cm.doc.toString().slice(app.tab.cm.selection.main.head).startsWith('undefinedFn')")
    await evaluate("edit.undo()")
    assert.equal(await script("app.tab.cm.doc.toString()"),source)
    await until("!app.issues.length")
    await size(390,844,true)
    await evaluate("api.hideDrawers();api.toggle('dock',false);await api.open('assets/Atrium.tnm','visual')")
    await until('document.querySelector("#frame").clientWidth>=300')
    assert(await script('document.documentElement.scrollWidth<=innerWidth'))
    await open('game/meridian.bid')
    await until('document.querySelector(".cm-content")?.offsetWidth>250')
})
