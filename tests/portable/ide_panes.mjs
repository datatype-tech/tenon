import assert from 'node:assert/strict'

export async function panes({evaluate,script,click,call,until,size,ready}){
    const key=async(key,code,modifiers)=>{
        for(const type of ['keyDown','keyUp'])await call('Input.dispatchKeyEvent',{type,key,code,modifiers})
    }
    const pair='["game/meridian.bid","game/alignment.bid"]'
    await evaluate('await api.goto("game/meridian.bid",1);const t=app.tab;'+
        'edit.change(t,{selection:{anchor:t.saved.indexOf("state.step(")+6}});edit.codeView().focus()')
    await key('F12','F12',1)
    await until('app.pair?.length===2&&document.querySelectorAll(".source-head").length===2')
    assert.deepEqual(await script('app.pair.map(t=>t.path)'),JSON.parse(pair))
    const focus=async i=>{
        const host=i?'#code':'#other-code'
        await script('document.querySelector("'+host+' .cm-content").focus()')
        await until('app.tab===app.pair['+i+']&&edit.codeView()?.hasFocus')
    }
    for(const i of [0,1]){
        await focus(i)
        await evaluate('edit.change(app.tab,{selection:{anchor:0}})')
        await call('Input.insertText',{text:'// Pane '+i+'\n'})
    }
    assert.deepEqual(await script('app.pair.map(t=>t.cm.doc.line(1).text)'),['// Pane 0','// Pane 1'])
    await key('z','KeyZ',2)
    assert.deepEqual(await script('app.pair.map(t=>t.cm.doc.toString()===t.saved)'),[false,true])
    await focus(0)
    await key('z','KeyZ',2)
    await until('app.pair.every(t=>t.cm.doc.toString()===t.saved)')
    // Dispatching an edit to the *other* file must update its mounted view too.
    await evaluate('edit.change(app.pair[1],{changes:{from:0,insert:"// 外部编辑\\n"}})')
    await until('document.querySelector("#code .cm-line").textContent==="// 外部编辑"')
    await focus(1);await key('z','KeyZ',2)
    await until('app.pair.every(t=>t.cm.doc.toString()===t.saved)')
    await evaluate('await api.goto("game/meridian.bid",29,5)')
    await until('app.focusSide===0&&app.pair[0].topLine?.pos>0')
    await size(390,844,true)
    await until('document.querySelector("#other-code").getBoundingClientRect().bottom<=document.querySelector("#code").getBoundingClientRect().top')
    await call('Page.reload')
    await until('typeof window.app==="undefined"||document.body?.dataset.ready==="true"&&!window.edit')
    await ready()
    await until('app.pair?.length===2&&app.tab===app.pair[0]')
    assert.deepEqual(await script('app.pair.map(t=>t.path)'),JSON.parse(pair))
    assert.equal(await script('app.tab.cm.doc.lineAt(app.tab.cm.selection.main.head).number'),29)
    await until('app.tab.scroll>0')
    await size(1500,960)
    await evaluate('await api.open("main.bid","source")')
    assert.deepEqual(await script('app.pair.map(t=>t.path)'),['main.bid','game/alignment.bid'])
    await click('#split')
    await until('!app.pair&&document.querySelectorAll("#stage .cm-editor").length===1')
    await key('\\','Backslash',2)
    await until('!!document.querySelector("#modal[open] .choice")')
    await script('[...document.querySelectorAll(".choice")].find(n=>n.textContent.startsWith("meridian.bid")).click()')
    await until('app.pair?.length===2&&app.tab.path==="game/meridian.bid"')
    await evaluate('await api.close(app.pair[0])')
    await until('!app.pair&&app.tab.path==="game/meridian.bid"')
    assert(await script('app.tab.cm.doc.toString()===app.tab.saved'))
}
