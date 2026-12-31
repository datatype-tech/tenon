/** Exercise the desktop UI without translating project content or discarding pending edits. */
import assert from 'node:assert/strict'
import {setTimeout as wait} from 'node:timers/promises'
import {writeFile,readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {boards,breakpoint} from './ide_local_boards.mjs'
import {browser,navigate,contextChanged} from './chrome.mjs'

const [url,,,project]=process.argv.slice(2)
const shots=process.env.TENON_EDITOR_SHOTS
const initial='检查器 · 全部保存\n',change='保存 · Scene\n'
const disk=()=>readFile(join(project,'assets','保存.txt'),'utf8')

await browser(false,async({call,script,errors})=>{
    for(const name of ['Page','Runtime','Log'])await call(name+'.enable')
    const click=selector=>script('document.querySelector('+JSON.stringify(selector)+').click()')
    const evaluate=body=>script('(async()=>{'+body+'})()')
    const resize=(width,height)=>call('Emulation.setDeviceMetricsOverride',
        {width,height,mobile:width<500,deviceScaleFactor:1})
    async function until(test){
        for(let i=0;i<470;i++){
            assert.deepEqual(errors,[])
            try{if(await script(test))return}catch(err){if(!contextChanged(err))throw err}
            await wait(100)
        }
        throw Error(test+' · '+(await script('document.body.innerText')).slice(-620))
    }
    async function ready(lang){
        await until('document.documentElement?.lang==="'+lang+'"&&document.body?.dataset.ready==="true"')
        await evaluate("window.core=await import('./core.js');window.api=core.act;window.app=core.state;"+
            "window.edit=await import('./editor.js')")
        assert.equal(await script('new URL(location.href).searchParams.get("reference")'),'kept')
    }
    async function screen(name){
        if(!shots)return
        await wait(200)
        const {data}=await call('Page.captureScreenshot',{format:'png'})
        await writeFile(join(shots,'Tenon-Editor-'+name+'.png'),Buffer.from(data,'base64'))
    }
    async function verifyChrome(){
        const text=await script('document.body.innerText')
        const labels=text.split('\n').filter(line=>/\p{Script=Han}/u.test(line))
        assert.deepEqual(labels.filter(label=>!['保存.txt','保存'].includes(label.trim())),[])
    }
    async function language(){
        await click('#project')
        await until('document.querySelector("#popup [title=简体中文]")')
        await click('#popup [title=简体中文]')
        await until('document.querySelector("#modal[open] [data-answer=yes]")')
        assert.equal(await script('document.querySelector("#modal h2").textContent'),'Change editor language')
    }
    /** Game templates and source text are separate from the editor's own labels. */
    function authored(){
        return evaluate(`
            const [input,ui,logic,ai]=await Promise.all(['controls','hud','logic','behavior'].map(
                name=>import('./'+name+'-data.js')))
            const templates=[[false,false],[false,true],[true,false],[true,false,true]]
            return {
                controls:templates.map(args=>input.encode({version:1,...input.template(...args)})),
                hud:['station','title','blank'].map(name=>ui.encode(ui.preset(name))),
                buttons:[ui.create('text'),ui.create('button')],
                logic:logic.encodeLogic(logic.starter()),ai:ai.encodeBehavior(ai.starter())
            }
        `)
    }
    async function profile(lang){
        await evaluate('await api.openGraphics()')
        await until('!!app.tab?.graphics?.data&&!!document.querySelector("#gfx-dlss_mode")')
        const previous=await script('app.tab.saved')
        const fields={dlss:'prefer',dlss_mode:'balanced',dlss_target:60,ray_reconstruction:true,
            dlss_model:'K',rr_model:'F',frame_generation:'auto',reflex:'boost'}
        for(const [name,value] of Object.entries(fields)){
            const field=JSON.stringify('#gfx-'+name)
            await evaluate('const n=document.querySelector('+field+');n.value='+JSON.stringify(String(value))+
                ';n.dispatchEvent(new Event("change"))')
            await until('app.tab.graphics.data.'+name+'==='+JSON.stringify(value))
        }
        const doc=await script('core.textOf(app.tab)')
        for(const [key,value] of Object.entries(fields))assert.equal(JSON.parse(doc)[key],value)
        if(lang==='en'){
            await until('!!document.querySelector(".gfx-output")?.dataset.pass')
            assert.equal(await script('document.querySelector("#gfx-aa option[value=off]").textContent'),'Off')
            assert.deepEqual(await script('[...document.querySelectorAll(".gfx-field label,.property-group summary span")]'+
                '.filter(n=>n.scrollWidth>n.clientWidth+1).map(n=>n.textContent)'),[])
            await screen('Graphics')
            await click('.gfx-native')
            await until('document.querySelector("#modal.native-dialog[open] .native-log pre")?.textContent.includes("CPU")')
            assert.doesNotMatch(await script('document.getElementById("modal").innerText'),/\p{Script=Han}/u)
            await screen('Device')
            await script('document.querySelector("#modal").close()')
        }
        await evaluate('edit.replace(app.tab,'+JSON.stringify(previous)+')')
        await until('core.modified().length===0')
        return doc
    }
    await resize(1480,940)
    await navigate(call,()=>call('Page.navigate',{url:url+'&reference=kept'}))
    await ready('en')
    await until('app.selected==="Statue"&&app.scene?.model.triangles>50000&&document.querySelector("#photo").naturalWidth>0')
    assert.equal(await script('document.getElementById("save").innerText.trim()'),'Save')
    assert.equal(await script('document.getElementById("pause").getAttribute("aria-label")'),'Pause or resume')
    assert.equal(await script('document.querySelector("#right h2").textContent.trim()'),'Inspector')
    await screen('English')
    await verifyChrome()
    const defaults=await authored()
    assert.equal(defaults.buttons[1].text,'跳跃')
    assert.equal(defaults.buttons[1].en,'Jump')
    const graphics=await profile('en')
    await evaluate("await api.open('assets/Atrium.tnm')")
    await until('app.selected==="Statue"&&app.scene?.model.triangles>50000&&document.querySelector("#photo").naturalWidth>0')
    await resize(390,844)
    await until('document.documentElement.scrollWidth<=innerWidth')
    await verifyChrome()
    assert(await script('[...document.querySelectorAll("#touchbar button")].every(b=>b.scrollWidth<=b.clientWidth+1)'))
    await screen('English-Mobile')
    await resize(1480,940)
    const helpers={call,click,evaluate,until,script,screen}
    const rule=await breakpoint(helpers)
    const graphs=await boards(helpers)
    await evaluate("await api.open('assets/保存.txt')")
    await until('app.tab?.path==="assets/保存.txt"&&!!edit.codeView()')
    const replace=txt=>script('edit.codeView().dispatch({changes:{from:0,to:edit.codeView().state.doc.length,insert:'+
        JSON.stringify(txt)+'}})')
    assert.equal(await script('core.textOf(app.tab)'),initial)
    await replace(change)
    await until('core.modified().length===1')
    await language()
    await screen('Language')
    await click('#modal [data-answer=""]')
    await until('!document.querySelector("#modal").open')
    assert.equal(await disk(),initial)
    assert.equal(await script('core.textOf(app.tab)'),change)
    assert.equal(await script('document.documentElement.lang'),'en')
    await language()
    await navigate(call,()=>click('#modal [data-answer=yes]'))
    await ready('zh-CN')
    assert.equal(await disk(),change)
    await evaluate("await api.open('assets/保存.txt')")
    assert.equal(await script('core.textOf(app.tab)'),change)
    assert.equal(await script('document.getElementById("save").innerText.trim()'),'保存')
    await replace(initial)
    assert(await evaluate('return api.save(true)'))
    assert.equal(await disk(),initial)
    assert.deepEqual(await authored(),defaults)
    assert.equal(await profile('zh-CN'),graphics)
    assert.deepEqual(await boards(helpers,graphs),graphs)
    await breakpoint(helpers,rule)
    assert.deepEqual(errors,[])
    console.log('Editor languages, draft cancellation, save and file identity OK')
})
