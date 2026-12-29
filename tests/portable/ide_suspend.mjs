import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {join} from 'node:path'

export async function suspend({call,click,evaluate,script,until,project}){
    const binary=join(project,'build','web','game.wasm')
    const shipped=await readFile(binary)
    const key=async (fn,modifiers=0)=>{
        for(const type of ['keyDown','keyUp'])await call('Input.dispatchKeyEvent',{type,key:fn,code:fn,modifiers})
    }
    const file='game/meridian.bid'
    const doc=await readFile(join(project,file))
    await evaluate("app.layout.liveSplit=true;app.debug.mode='off';await api.goto('game/meridian.bid',28,10);edit.codeView().focus()")
    await key('F9',1)
    await until('!!document.querySelector(".source-dialog[open]")')
    for(const name of ['state.ticks','state.paused','state.yaw','file'])
        await click('.variable-chips [title^="添加 '+name+' ·"]')
    await evaluate('document.querySelector(".source-dialog [type=number]").value=4')
    await click('.source-dialog [data-answer=apply]')
    await until('app.debug.statements.length===1')
    await click('#run')
    await until('app.hold||app.job?.state==="error"',1800)
    assert(await script('!!app.hold'),await script('app.job.log?.slice(-1000)'))
    await until('app.tab.path==="game/meridian.bid"&&!!document.querySelector(".source-stop.hit")')
    const record=await script('app.hold')
    assert.equal(record.line,28)
    assert.equal(record.visit,5)
    assert.equal(record.values['state.ticks'],4)
    assert.equal(record.values['state.paused'],false)
    assert.equal(typeof record.values['state.yaw'],'number')
    assert(record.values.file.endsWith('Atrium.tnm'))
    await key('F10')
    await until('app.hold?.path==="game/alignment.bid"&&app.tab.path==="game/alignment.bid"')
    assert.equal(await script('app.hold.owner'),'step')
    await key('F6')
    await until('app.hold?.path==="game/meridian.bid"&&app.hold.visit===6')
    assert.equal(await script('app.hold.values["state.ticks"]'),5)
    await click('[title="移除语句断点"]')
    await until('app.debug.statements.length===0')
    await click('#pause')
    await until('!app.hold&&app.stats?.renderer==="webgpu"&&Number(app.stats.completed)>1')
    await click('#stop')
    await until('!app.playing')
    assert.deepEqual(await readFile(binary),shipped)
    assert.deepEqual(await readFile(join(project,file)),doc)
    const wasm=await readFile(join(project,'build','web-debug','game.wasm'))
    const imports=b=>WebAssembly.Module.imports(new WebAssembly.Module(b)).map(v=>v.name)
    assert(imports(wasm).includes('suspendLine'))
    assert(!imports(shipped).includes('suspendLine'))
    const cache=join(project,'build','.tenon-objects','web')
    for(const [tag,data] of [['preview',shipped],['debug',wasm]]){
        const file=await readFile(join(cache,'asyncify-'+tag+'.bin'))
        assert.deepEqual(file.subarray(64),data)
    }
    await evaluate("app.debug.mode='break';await api.open('assets/Atrium.tnm','visual');api.side('debug')")
}
