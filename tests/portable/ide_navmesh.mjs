import assert from 'node:assert/strict'
import {setTimeout as wait} from 'node:timers/promises'
import {browser} from './chrome.mjs'

const tour=process.argv[3]==='tour'
await browser(false,async({call,script,errors})=>{
    const evaluate=body=>script('(async()=>{'+body+'})()')
    async function until(test){
        for(let i=0;i<220;i++){
            assert.deepEqual(errors,[])
            if(await script(test))return
            await wait(70)
        }
        throw Error(test+'\n'+(await script('document.body.innerText')).slice(-800)+
            '\n'+await script("window.n?.('status')?.parentElement?.parentElement?.innerText"))
    }
    const ready=()=>until('n("status")?.dataset.state==="found"')
    const click=sel=>script('document.querySelector('+JSON.stringify(sel)+').click()')
    const size=(width,height,mobile)=>call('Emulation.setDeviceMetricsOverride',
        {width,height,mobile,deviceScaleFactor:1})
    const login=async()=>{
        await until('document.body?.dataset.ready==="true"')
        await evaluate("window.core=await import('./core.js');window.api=core.act;window.app=core.state;"+
            "window.editor=await import('./editor.js');window.doc=()=>JSON.parse(core.textOf(app.tab));"+
            "window.n=id=>document.querySelector('.route-panel')?.shadowRoot?.getElementById(id)")
    }
    for(const key of ['Page','Runtime','Log'])await call(key+'.enable')
    await size(1500,960,false)
    await call('Page.navigate',{url:process.argv[2]})
    await login()
    await until('app.scene?.path===app.tab?.path&&app.scene?.input===app.tab.text')
    await click('#nav-build')
    await until('document.querySelector("#route-floor")?.value==="Floor"')
    const cell=async value=>script('window.a=document.querySelector(".nav-numbers input");a.value='+value+
        ';a.dispatchEvent(new Event("input",{bubbles:true}));document.querySelector("[data-answer=ok]").disabled')
    assert.equal(await cell(-1),true)
    assert.equal(await cell(.25),false)
    await script('document.getElementById("route-file").value="assets/Walk.tnav"')
    await click('[data-answer=ok]')
    await ready()
    assert.deepEqual(await script('[app.tab.path,doc().version,doc().faces.length,n("width").value]'),
        ['assets/Walk.tnav',2,tour?165:290,'0'])
    if(tour)assert.equal(await script('n("length").textContent'),'20.17')
    const add=()=>script('n("add-link").click();n("name").value="Express";n("new-link").requestSubmit()')
    await add()
    await ready()
    assert.equal(await script('doc().links[0].name'),'Express')
    await script('n("undo").click()')
    await ready()
    assert.equal(await script('app.tab.saved===core.textOf(app.tab)'),true)
    await add()
    await ready()
    await evaluate('await api.save()')
    assert.equal(await evaluate('return JSON.parse((await core.api("document?path=assets/Walk.tnav")).text).links[0].name'),'Express')
    await script('window.bad=doc();bad.links[0].width=0;editor.replace(app.tab,JSON.stringify(bad))')
    await until('app.issues.some(i=>i.path===app.tab.path&&i.message.includes("连接"))&&!n("map")')
    await script('editor.undo()')
    await ready()
    await until('!app.issues.some(i=>i.path===app.tab.path)')
    assert.equal(await script('app.tab.saved===core.textOf(app.tab)'),true)
    if(!tour){
        await evaluate('await api.open("assets/Mezzanine.tnav","visual")')
        await ready()
        assert.equal(await script('n("length").textContent'),'3.00')
        await script('n("links").querySelector("input").click()')
        await until('n("length").textContent==="11.50"')
        assert.equal(await script('app.tab.saved===core.textOf(app.tab)'),true)
    }
    await size(390,844,true)
    await call('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5})
    await wait(400)
    const [x,y,w]=await evaluate('const r=n("map").getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2,r.width]')
    assert.ok(w>300&&w<=390&&y>100&&y<730)
    const check=()=>script('[n("start0").value,n("end2").value,n("length").textContent]')
    const png=()=>script('n("map").toDataURL()')
    const before=await check(),picture=await png()
    for(const dx of [32,58,86,114,0]){
        const touchPoints=dx?[{id:1,x:x-dx,y},{id:2,x:x+dx,y}]:[]
        await call('Input.dispatchTouchEvent',{type:!dx?'touchEnd':dx===32?'touchStart':'touchMove',touchPoints})
    }
    await wait(180)
    assert.ok(await png()!==picture)
    assert.deepEqual(await check(),before)
    assert.deepEqual(errors,[])
})
