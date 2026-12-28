import assert from 'node:assert/strict'

export async function navigation({evaluate,script,click,call,until}) {
    const arrow=async key=>{
        for(const type of ['keyDown','keyUp'])await call('Input.dispatchKeyEvent',{type,key,code:key,modifiers:1})
    }
    await evaluate('await api.goto("game/meridian.bid",4);window.caller=app.tab;'+
        'window.method=caller.saved.indexOf("state.step(")+6;'+
        'edit.change(caller,{selection:{anchor:method,head:method+4}});edit.codeView().focus()')
    for(const type of ['keyDown','keyUp'])await call('Input.dispatchKeyEvent',{type,key:'F12',code:'F12',windowsVirtualKeyCode:123})
    await until('app.tab.path==="game/alignment.bid"')
    await evaluate('edit.change(caller,{changes:{from:0,insert:"// 新增行\\n"}})')
    await arrow('ArrowLeft')
    await until('app.tab===caller')
    assert.equal(await script('caller.cm.sliceDoc(caller.cm.selection.main.from,caller.cm.selection.main.to)'),'step')
    await arrow('ArrowRight')
    await until('app.tab.path==="game/alignment.bid"')
    await click('#nav-back')
    await until('app.tab===caller')
    await evaluate('edit.undo();await api.goto(caller.path,16,7)')
    await click('#nav-back')
    await until('app.tab===caller&&caller.cm.selection.main.anchor===method')
    await click('#nav-forward')
    await until('caller.cm.doc.lineAt(caller.cm.selection.main.head).number===16')
    await evaluate('await api.goto("game/alignment.bid",2);await api.close(caller);await api.back()')
    await until('app.tab.path==="game/meridian.bid"')
    assert.equal(await script('app.tab.cm.doc.lineAt(app.tab.cm.selection.main.head).number'),16)
    await evaluate('await api.goto("game/meridian.bid",12)')
    assert(await script('document.getElementById("nav-forward").disabled'))
    assert(await script('app.tab.cm.doc.toString()===app.tab.saved'))
}
