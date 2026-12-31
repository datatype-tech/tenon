/** Compare actual independent tabs, sharing an origin, storage and the editor server. */
import assert from 'node:assert/strict'
import {readFile,unlink,writeFile} from 'node:fs/promises'
import {setTimeout as wait} from 'node:timers/promises'
import {reload} from './chrome.mjs'

export async function concurrentRecovery({url,newPage,script,evaluate,replace,until,answer,click,file,reopen}){
    const other=await newPage(url)
    const run=body=>other.script('(async()=>{'+body+'})()')
    async function ready(){
        for(let i=0;i<250;i++){
            if(await other.script('document.body?.dataset.ready==="true"')){
                await run("window.c=await import('./core.js');window.j=await import('./drafts.js');"+
                    "window.editor=await import('./editor.js');await c.act.open('moved.txt')")
                return
            }
            await wait(50)
        }
        throw Error('Second editor did not open')
    }
    await ready()
    const list='const j=await import("./journal.js");return (await j.listEntries()).filter(i=>i.name==="moved.txt")'
    const put=async text=>run('editor.replace(c.state.tab,'+JSON.stringify(text)+');await j.flush(c.state.tab,true)')
    await replace('一号窗口\n')
    await evaluate('await journal.flush(app.tab,true)')
    await put('二号窗口\n')
    const rows=await evaluate(list)
    assert.equal(rows.length,2)
    assert.equal(rows.filter(row=>row.own).length,1)
    const timer=setInterval(()=>other.call('Page.handleJavaScriptDialog',{accept:true}).catch(()=>{}),80)
    try{await reload(other.call);await ready()}finally{clearInterval(timer)}
    assert.equal(await other.script('c.textOf(c.state.tab)'),'二号窗口\n')
    assert(await evaluate('return await api.save()'))
    assert.equal(await readFile(file,'utf8'),'一号窗口\n')
    const [foreign]=await evaluate(list)
    assert.equal(foreign.own,false)
    const before=await evaluate('return (await (await import("./journal.js")).lookup('+JSON.stringify(foreign.id)+')).time')
    await put('二号窗口，新修改\n')
    const remove='return await (await import("./journal.js")).erase('+JSON.stringify(foreign)+','+before+')'
    assert.equal(await evaluate(remove),false)
    assert.equal(await run('return (await j.recover("moved.txt")).text'),'二号窗口，新修改\n')
    await other.close()
    await evaluate('await (await import("./recovery.js")).drafts()')
    await until('document.querySelector("#modal .choice")?.textContent.includes("moved.txt")')
    await click('#modal .choice')
    await until('!!document.querySelector("#modal [data-answer=restore]")')
    await answer('restore')
    await until('core.textOf(app.tab)==="二号窗口，新修改\\n"')
    assert(await script('app.tab.conflict&&core.dirty(app.tab)'))
    assert.equal(await readFile(file,'utf8'),'一号窗口\n')
    await evaluate('await api.close(app.tab,true);await api.open("moved.txt")')

    /** Recreate a missing source without replacing a competing writer's new file. */
    await replace('重新创建\n')
    await unlink(file)
    await evaluate('window.saving=api.save()')
    await until('!!document.querySelector("#modal [data-answer=save]")')
    await answer('save')
    await until('!!document.querySelector("#modal [data-answer=yes]")')
    await writeFile(file,'刚刚创建的文件\n')
    await answer('yes')
    assert(await evaluate('try{await saving;return false}catch{return true}'))
    assert.equal(await readFile(file,'utf8'),'刚刚创建的文件\n')
    assert.equal(await script('core.textOf(app.tab)'),'重新创建\n')
    await unlink(file)
    await reopen()
    assert(await evaluate('return (await import("./journal.js")).listEntries().then(rows=>rows.some(r=>r.own&&r.name==="moved.txt"))'))
    await evaluate('await (await import("./recovery.js")).drafts()')
    const own='[...document.querySelectorAll("#modal .choice")].find(b=>b.textContent.includes("moved.txt")&&b.textContent.includes("本窗口"))'
    await until('!!'+own)
    await script(own+'.click()')
    await until('!!document.querySelector("#modal [data-answer=restore]")')
    await answer('restore')
    await until('!!document.querySelector("#modal [data-answer=yes]")')
    await answer('yes')
    await until('app.tab.path==="moved.txt"&&!core.dirty(app.tab)')
    assert.equal(await readFile(file,'utf8'),'重新创建\n')
}
