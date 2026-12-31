import assert from 'node:assert/strict'
import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'

/** Use two live editor windows. Delay one HTTP response to exercise typing during a request. */
export async function testCoedit({click,script,evaluate,until,call,project,url,newPage,errors}){
    const path='assets/Harbor.tnm',disk=join(project,path)
    const original='level Harbor {\n    # 晨曦码头\n    entity Pier { type=box; pos=0,1,0; size=1,1,1; }\n}\n'
    const resize=(width,height)=>call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false})
    const shot=async name=>{
        if(!process.env.TENON_EDITOR_SHOTS)return
        await wait(180)
        const {data}=await call('Page.captureScreenshot',{format:'png'})
        await writeFile(join(process.env.TENON_EDITOR_SHOTS,'coedit-'+name+'.png'),Buffer.from(data,'base64'))
    }
    await resize(1440,936)
    await evaluate('await core.api("create",'+JSON.stringify({path,text:original})+');await api.refresh()')
    const other=await newPage(url)
    const run=body=>other.script('(async()=>{'+body+'})()')
    async function see(expr,limit=200){
        for(let i=0;i<limit;i++){
            assert.deepEqual(errors,[])
            if(await other.script(expr))return
            await wait(70)
        }
        throw Error('Other client: '+expr+'\n'+(await other.script('document.body.innerText')).slice(-900))
    }
    await see('document.body?.dataset.ready==="true"')
    await run("window.core=await import('./core.js');window.api=core.act;window.app=core.state;"+
        "window.edit=await import('./editor.js')")
    const joinTab=async (send,expect,name)=>{
        await send('await api.open("'+path+'","source");window.t=app.tab;window.value=()=>core.textOf(t);'+
            'app.settings.autosave=true;window.by=id=>document.getElementById(id);by("shared").click()')
        await expect('!!by("shared-name")')
        await send('by("shared-name").value="'+name+'";by("modal").querySelector("[data-answer=join]").click()')
        await expect('!!by("shared-lock")&&!!t.coedit||app.logs.some(l=>l.level==="error")')
        const errors=await send('return app.logs.filter(l=>l.level==="error")')
        assert.deepEqual(errors,[])
        await send('by("modal").close("")')
    }
    await call('Page.bringToFront')
    await joinTab(evaluate,until,'林岚')
    await other.call('Page.bringToFront')
    await joinTab(run,see,'陈舟')
    await call('Page.bringToFront')
    await until('t.coedit.users.length===2')
    await run('edit.position(t,3,19);await api.coeditTick(t)')
    await until('!!document.querySelector(".shared-caret[data-peer=陈舟]")&&t.coedit.users.find(u=>u.name==="陈舟").column===19')
    await click('#shared')
    await until('!!document.querySelector(".sh-go:enabled")')
    await click('.sh-go:enabled')
    await until('t.cm.selection.main.head===t.cm.doc.line(3).from+18')
    const block='const original=fetch;window.release=null;window.fetch=async(...args)=>{'+
        'const response=await original(...args);if(String(args[0]).endsWith("api/coedit")){'+
        'window.fetch=original;await new Promise(done=>window.release=done)}return response};'+
        'window.waiting=api.coeditTick(t)'
    const patch=(before,after)=>'edit.replace(t,value().replace("'+before+'","'+after+'"));'
    const push='await api.coeditTick(t);'
    const resume='window.release();await waiting;'+push+push
    await evaluate(block)
    await until('!!window.release')
    await run(patch('0,1,0','0,2,0')+push)
    await evaluate(patch('1,1,1','4,1,1')+resume)
    await see('value().includes("size=4,1,1")&&value().includes("pos=0,2,0")')
    const merged=original.replace('0,1,0','0,2,0').replace('1,1,1','4,1,1')
    assert.equal(await script('value()'),merged)
    await wait(1850)
    assert.equal(await readFile(disk,'utf8'),original)
    await run('await api.sharedUndo(t)')
    await until('value().includes("pos=0,1,0")&&value().includes("size=4,1,1")')
    await run('await api.sharedUndo(t,true)')
    await until('value().includes("pos=0,2,0")')
    await evaluate(block)
    await until('!!window.release')
    await run(patch('0,2,0','0,5,0')+push)
    await evaluate(patch('0,2,0','0,3,0')+resume)
    await until('!!t.coedit?.clash')
    await click('#shared')
    await until('!!by("shared-local-0")')
    await click('#shared-local-0')
    await until('!by("shared-apply").disabled')
    await shot('desktop')
    await resize(390,844)
    await shot('mobile')
    assert(await script('by("modal").scrollWidth<=by("modal").clientWidth'))
    await click('#shared-apply')
    await see('value().includes("pos=0,3,0")')
    await resize(1440,936)
    await until('!by("shared-apply")')
    await click('#shared-lock')
    await see('t.coedit.owner>0&&t.coedit.owner!==t.coedit.mine')
    await run(patch('4,1,1','7,1,1')+push)
    await evaluate(push)
    assert(await script('value().includes("4,1,1")'))
    await click('#shared-lock')
    await until('value().includes("7,1,1")')
    await click('#shared-save')
    await see('!core.dirty(t)')
    const published=await script('value()')
    assert.equal(await readFile(disk,'utf8'),published)
    await click('#shared-leave')
    await until('!t.coedit')
    await see('t.coedit.users.length===1')
    await run(patch('7,1,1','8,1,1')+push)
    await writeFile(disk,original)
    await see('!t.coedit&&!!t.conflict&&value().includes("8,1,1")')
    assert.equal(await readFile(disk,'utf8'),original)
    console.log('Coedit cursor, merge, history, choice, lock, save and external drift OK')
}
