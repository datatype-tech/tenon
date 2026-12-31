import assert from 'node:assert/strict'
import {setTimeout as wait} from 'node:timers/promises'
import {browser} from './chrome.mjs'

const tour=process.argv[3]==='tour'
await browser(false,async({call,script,errors})=>{
    const evaluate=body=>script('(async()=>{'+body+'})()')
    async function until(test,attempts=220){
        for(let i=0;i<attempts;i++){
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
    const opened=Date.now()
    await until('app.scene?.path===app.tab?.path&&app.scene?.input===app.tab.text')
    if(!tour){
        const coarse=Date.now()-opened
        const check='app.scene.pixels.length===app.scene.cols*app.scene.rows'
        assert(await script(check))
        await until('!app.scene.pendingDetail&&app.scene.model.width===app.settings.preview',600)
        assert(await script(check+'&&app.scene.cols===app.scene.model.width'))
        console.log('Editable scene ms',coarse,'full preview ms',Date.now()-opened)
    }
    /** Inspect nested and imported meshes using their real parent and camera;
     * a temporary collision proxy must leave the saved scene unchanged. */
    const entity=tour?'Statue':'Amber'
    await script('window.target='+JSON.stringify(entity)+';api.select(target);document.querySelector(".proxy-settings").open=true')
    const field=async(name,v)=>evaluate('const n=document.querySelector(\'[name="'+name+'"]\');n.value='+
        JSON.stringify(v)+'; n.dispatchEvent(new Event(n.tagName==="SELECT"?"change":"input",{bubbles:true}))')
    await field('collider','capsule')
    await until('!!document.querySelector("#navigation-proxies path")')
    const path=()=>script('document.querySelector("#navigation-proxies path")?.getAttribute("d")')
    const beforeScale=await path()
    assert(!beforeScale.includes('NaN'))
    await field('collider_size.1',0)
    assert(await script('document.querySelector(".property-apply .primary").disabled'))
    await field('collider_size.1',1.9)
    await field('collider_offset.0',.11)
    await wait(90)
    assert.notEqual(await path(),beforeScale)
    assert(await evaluate('return await api.applyFields()'),await script('app.issues'))
    assert.deepEqual(await script('((p)=>[p.collider,p.collider_size,p.collider_offset])(app.scene.byName.get(target).properties)'),
        ['capsule',[1,1.9,1],[.11,0,0]])
    await script('editor.undo()')
    await until('app.tab.saved===app.scene.input&&app.scene.byName.get(target).properties.collider===undefined')
    if(!tour){
        await script('api.select(["Amber","Pearl"])')
        await field('collider','box')
        await until('document.querySelectorAll("#navigation-proxies path").length===2')
        assert(await evaluate('return await api.applyFields()'),await script('app.issues'))
        assert(await script('["Amber","Pearl"].every(k=>app.scene.byName.get(k).properties.collider==="box")'))
        await script('editor.undo()')
        await until('app.tab.saved===app.scene.input')
    }
    await script('document.querySelector(".proxy-settings").open=false')
    await until('!document.querySelector("#navigation-proxies path")')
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
    /** Reload a query-only closure on the start face. A valid mesh stays clean. */
    await evaluate('const t=app.tab,p=t.routeQuery.start;'+
        't.routeQuery.obstacles=[{shape:"cylinder",center:[p[0],p[1]+.5,p[2]],radius:.1,height:1}];'+
        't.navigation.changed()')
    await until('n("status")?.dataset.state==="blocked"')
    assert.equal(await script('app.tab.saved===core.textOf(app.tab)&&!n("obstacle-summary").hidden'),true)
    await script('n("obstacle-summary").click()')
    assert.equal(await script('n("obstacle-kind").value'),'cylinder')
    await script('n("obstacle-cy").value=500;n("obstacle-cy").dispatchEvent(new Event("change"))')
    await ready()
    assert.equal(await script('app.tab.routeQuery.obstacles[0].center[1]'),500)
    await script('n("undo").click()')
    await until('n("status").dataset.state==="blocked"')
    await script('n("obstacle-delete").click();n("start").click()')
    await ready()
    assert.equal(await script('!app.tab.routeQuery.obstacles&&app.tab.saved===core.textOf(app.tab)'),true)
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
    const terraces=await (await import('node:fs/promises')).readFile(
        new URL('../../samples/levels/Terraces.tnm',import.meta.url),'utf8')
    const route=await evaluate('const {navigationClient}=await import("./route-client.js"),client=navigationClient();'+
        'try{const map=await client.request('+JSON.stringify(terraces)+
        ',{bake:"Terraces.tnm",floor:"Lower,Ramp,Upper",cell:.15,slope:42});'+
        'return await client.request(map,{start:[-4,0,0],end:[4,3,0],snap:.01})}finally{client.close()}')
    assert.equal(route.distance,9)
    assert.deepEqual(route.links,[-1,-1,-1,-1])
    if(!tour){
        await size(1440,900,false)
        await evaluate('await api.open("assets/Terraces.tnm","visual")')
        await until('app.scene?.path==="assets/Terraces.tnm"&&app.scene.input===core.textOf(app.tab)')
        await evaluate('void api.bakeNavigation("Lower")')
        await until('core.$("route-floor")?.value==="Lower"')
        await click('.route-floors summary')
        await until('!!document.querySelector("[data-floor=Ramp]")')
        await click('[data-floor=Ramp]')
        await click('[data-floor=Upper]')
        assert(await script('document.querySelector("[data-answer=ok]").disabled'))
        await script('const input=core.$("route-slope");input.value=42;input.dispatchEvent(new Event("input",{bubbles:true}))')
        assert(!await script('document.querySelector("[data-answer=ok]").disabled'))
        if(process.env.TENON_EDITOR_SHOTS){
            const {data}=await call('Page.captureScreenshot',{format:'png'})
            const {writeFile}=await import('node:fs/promises')
            await writeFile(process.env.TENON_EDITOR_SHOTS+'/terraces-bake.png',Buffer.from(data,'base64'))
        }
        await click('[data-answer=ok]')
        await until('app.tab.path==="assets/Terraces.tnav"&&!!n("map")')
        assert(await script('doc().points.some(p=>p[1]===3)&&doc().points.some(p=>p[1]===0)'))
    }
    assert.deepEqual(errors,[])
})
