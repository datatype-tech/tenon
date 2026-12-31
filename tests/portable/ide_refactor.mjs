import assert from 'node:assert/strict'

export async function refactor({call,click,evaluate,script,until}){
    /** Meridian.begin has data, stage and options in the same lexical scope. */
    const original=await script('app.tab.cm.doc.toString()')
    const set=pos=>evaluate('edit.change(app.tab,{selection:{anchor:'+pos+'}});edit.codeView().focus()')
    const hot=async(key,modifiers=0)=>{
        const codes={F2:113,F12:123,Enter:13}
        for(const type of ['keyDown','keyUp'])
            await call('Input.dispatchKeyEvent',{type,key,code:key,modifiers,windowsVirtualKeyCode:codes[key]})
    }
    await set(original.indexOf('data.value')+2)
    await hot('F12')
    await until('app.tab.cm.selection.main.head==='+original.indexOf('data=std.result'))
    await hot('F12',8)
    await until('document.querySelectorAll("dialog[open] .rename-hit").length===3')
    await click('[data-answer=rename]')
    await until('!!document.querySelector("dialog[open] #rename-name")')
    await call('Input.insertText',{text:'stage'})
    assert(await script('document.querySelector("[data-answer=apply]").disabled'))
    await evaluate('document.getElementById("rename-name").select()')
    await call('Input.insertText',{text:'levelData'})
    assert.equal(await script('document.querySelectorAll(".rename-box ins:not(:empty)").length'),3)
    await click('[title="用 Bid 检查修改后的草稿"]')
    await until('document.querySelector(".rename-box [role=status]")?.textContent==="Bid 草稿检查通过"')
    await hot('Enter')
    await until('app.tab.cm.doc.toString().includes("levelData.value")')
    assert.equal(await script('app.tab.cm.doc.toString()'),original.replace(/\bdata\b/g,'levelData'))
    await evaluate('edit.undo()')
    assert.equal(await script('app.tab.cm.doc.toString()'),original)

    /** The caller can be closed. Opening it and staging a rename must
     * preserve selection and let either tab undo or redo the whole set. */
    await set(original.indexOf('Meridian()')+2)
    await hot('F2')
    await until('document.querySelectorAll("dialog[open] .rename-file").length===2')
    await call('Input.insertText',{text:'Clockwork'})
    await click('[title="用 Bid 检查修改后的草稿"]')
    await until('document.querySelector(".rename-box [role=status]")?.textContent==="Bid 草稿检查通过"')
    await hot('Enter')
    const edits='app.tabs.filter(t=>t.cm?.doc.toString().includes("Clockwork")).length'
    await until(edits+'===2')
    assert.equal(await script('app.tab.path'),'game/meridian.bid')
    await evaluate('edit.undo()')
    assert.equal(await script(edits),0)
    await evaluate('edit.undo(true)')
    assert.equal(await script(edits),2)
    await evaluate('edit.undo()')
    assert.equal(await script('app.tab.cm.doc.toString()'),original)
    await set(original.indexOf('command.mute')+1)
    await hot('F2')
    await until('!!document.querySelector("dialog[open] #rename-name")')
    assert.equal(await script('document.querySelector("#rename-name").value'),'command')
    await click('.rename-box .modal-actions button')
    assert.equal(await script('app.tab.cm.doc.toString()'),original)
}
