import assert from 'node:assert/strict'
import {setTimeout as wait} from 'node:timers/promises'
import {contextChanged} from './chrome.mjs'

export async function relocate({script,evaluate,click,until,newPage}){
    const old='assets/Courier.tnam',next='assets/Stage.tnam'
    const preview=async (a,b)=>{
        await evaluate('window.done=null;window.moving=api.rename(app.files.get('+JSON.stringify(a)+'),'+JSON.stringify(b)+
            ').then(()=>done="ok",e=>done=e.message)')
        await until('!!document.querySelector("dialog.move-review[open]")||!!window.done')
        assert.equal(await script("window.done"),null)
        const panel='document.querySelector("dialog.move-review")'
        assert(await script(panel+'.querySelector(".cm-mergeView")!==null'))
        assert(await script(panel+'.scrollWidth<='+panel+'.clientWidth'))
    }
    const finish=async(cancel=false)=>{
        await click(cancel?'#modal .modal-actions button':'#modal [data-answer="move"]')
        await until('!!window.done')
        return script('window.done')
    }
    await preview(old,next)
    assert.equal(await script('document.querySelector(".move-file.active").dataset.from'),'game.bid')
    assert.equal(await finish(true),'ok')
    assert(await script('app.files.has("assets/Courier.tnam")&&!app.files.has("assets/Stage.tnam")'))
    /** A second, independently loaded workspace writes while the preview is open. */
    await preview(old,next)
    const peer=await newPage(await script('location.href'))
    try{
        for(let i=0;i<450;i++){
            try{
                if(await peer.script('document.body?.dataset.ready==="true"'))break
            }catch(e){if(!contextChanged(e))throw e}
            await wait(75)
        }
        assert(await peer.script('document.body?.dataset.ready==="true"'))
        const id=await peer.script('import("./core.js").then(m=>m.state.project.localId)')
        assert(id&&id===await script('app.project.localId'))
        await peer.script('import("./store.js").then(m=>m.write("create",{path:"assets/Peer.txt",text:"concurrent edit"}))')
        assert(!await script('app.files.has("assets/Peer.txt")'))
    }finally{await peer.close()}
    assert.match(await finish(),/重新预览/)
    assert(await script('app.files.has("assets/Peer.txt")&&app.files.has("assets/Courier.tnam")&&'+
        '!app.files.has("assets/Stage.tnam")&&!app.sources["game.bid"].includes("/Stage.tnam")'))
    for(const [a,b] of [[old,next],[next,old]]){
        await preview(a,b)
        assert.equal(await finish(),'ok')
        await until('app.tab.machine?.mesh?.clips.length===13')
        assert.equal(await script('app.project.motion'),b===old)
        assert.equal(await script('app.tab.machine.model'),'assets/Courier.glb')
        assert(await script('app.sources["game.bid"].includes('+JSON.stringify(b.slice(6))+')'))
    }
    for(const [a,b] of [['Courier','Brass'],['Brass','Courier']]){
        await preview('assets/'+a+'.glb','assets/'+b+'.glb')
        assert.equal(await finish(),'ok')
        await until('app.sources["assets/Rehearsal.tnm"].includes('+JSON.stringify(b+'.glb')+')')
        assert(await script('app.files.has('+JSON.stringify('assets/'+b+'.glb')+')'))
    }
    const create=async (path,text=null)=>{
        await evaluate("const store=await import('./store.js');await store.write('create',"+
            JSON.stringify({path,text:text||'',folder:text==null})+")")
    }
    await create('tools')
    await create('tools/tick.bid','var count=12;\n')
    await create('example.bid','private var t=import("tools.tick"); // tools.tick\n')
    await evaluate('await api.refresh()')
    await preview('tools','scripts')
    assert.equal(await finish(),'ok')
    assert.equal(await script('app.sources["example.bid"]'),'private var t=import("scripts.tick"); // tools.tick\n')
    assert(await script('app.files.has("scripts/tick.bid")&&!app.files.has("tools")'))
    assert.equal(await evaluate("return (await import('./store.js')).history('example.bid').length"),1)
    await create('assets/Set')
    await create('assets/Set/Empty')
    await create('assets/Set/Gild.txt','铜釉')
    await evaluate("await api.refresh();window.deleted=api.remove(app.files.get('assets/Set'))")
    await until('!!document.querySelector("#modal[open] .dialog-text")')
    assert.match(await script('document.querySelector("#modal .dialog-text").textContent'),/1 个文件，1 个子目录/)
    await click('#modal [data-answer=yes]')
    await evaluate('await deleted;api.dock("history")')
    assert(!await script('app.files.has("assets/Set")'))
    await click('[title="回收站"]')
    await until('!!document.querySelector(".history-row button[title=还原]")')
    assert.match(await script('document.querySelector(".history-row").textContent'),/Set · 2 项/)
    await click('.history-row button[title=还原]')
    await until('!!document.querySelector("#modal[open] .dialog-text")')
    await click('#modal [data-answer=yes]')
    await until('app.files.has("assets/Set/Empty")&&app.sources["assets/Set/Gild.txt"]==="铜釉"')
    await evaluate('await api.open("assets/Courier.tnam","visual")')
    await until('app.tab.machine?.mesh?.clips.length===13')
}
