import assert from 'node:assert/strict'

/** Compare what the real debugger stores when the user reopens the same source location. */
export async function breakpoint({call,click,evaluate,until,script,screen},stored){
    await evaluate("await api.goto('game/meridian.bid',28,10);edit.codeView().focus()")
    for(const type of ['keyDown','keyUp'])
        await call('Input.dispatchKeyEvent',{type,key:'F9',code:'F9',modifiers:1})
    await until('!!document.querySelector(".source-dialog[open]")')
    if(stored){
        assert.deepEqual(await script('app.debug.statements'),[stored])
        assert.equal(await script('document.querySelector(".source-dialog [type=number]").value'),'2')
        assert.equal(await script('document.querySelector(\'.source-dialog [aria-label="命中条件"]\').value'),stored.condition)
        await click('.source-dialog [data-answer=remove]')
        await until('app.debug.statements.length===0')
        return
    }
    for(const variable of ['state.ticks','state.paused','state.yaw','file'])
        await click('.variable-chips [title^="Add '+variable+' ·"]')
    await evaluate('const box=document.querySelector(".source-dialog");box.querySelector("[type=number]").value=2;'+
        'const field=box.querySelector("[aria-label=Condition]");field.value="state.ticks >= 4";'+
        'field.dispatchEvent(new Event("input"))')
    await screen('Breakpoint')
    await click('.source-dialog [data-answer=apply]')
    await until('app.debug.statements.length===1')
    const rule=await script('app.debug.statements[0]')
    assert.equal(rule.skip,2)
    assert.equal(rule.condition,'state.ticks >= 4')
    assert.deepEqual(rule.values.map(x=>x[0]),['state.ticks','state.paused','state.yaw','file'])
    return rule
}

/** Save the same graph identifiers across locales. Localized node captions stay out of the files. */
export async function boards({click,evaluate,until,script,screen},before){
    const set=(selector,value)=>evaluate('const e=document.querySelector('+JSON.stringify(selector)+');'+
        'e.value='+JSON.stringify(value)+';e.dispatchEvent(new Event("change"))')
    const state=()=>script('JSON.parse(core.textOf(app.tab))')
    async function save(){
        assert(await evaluate('return api.save(true)'))
        await until('!core.modified().length')
    }
    await evaluate('await api.openLogic()')
    await until('document.querySelectorAll(".logic-node").length===4')
    if(!before){
        await click('[title="New function"]')
        await until('app.tab.logic?.selected==="Function1"')
        await set('#logic-key','speed')
        await set('#logic-input','axis')
        await set('#logic-id','Boost')
        await until('app.tab.logic?.selected==="Boost"')
        await save()
        await screen('Function')
    }else{
        assert.deepEqual(await state(),before.logic)
        await set('.logic-scope select','Boost')
        await until('app.tab.logic?.selected==="Boost"')
        assert.equal(await script('document.querySelector("#logic-key").value'),'speed')
        await set('#logic-key','rate')
        await until('app.tab.logic.data.nodes.at(-1)?.source==="rate"')
        await click('#undo')
        await until('!core.modified().length')
        assert.deepEqual(await state(),before.logic)
    }
    const logic=await state()
    await evaluate('await api.openBehavior()')
    await until('document.querySelectorAll(".ai-item").length===8')
    const frame=before?'[title="模拟行为一帧"]':'[title="Simulate one behavior frame"]'
    if(before)assert.deepEqual(await state(),before.behavior)
    await click(frame)
    await until('app.tab.behavior.trace?.last==="East"')
    await set('.logic-footer select','fire')
    await click(frame)
    await until('app.tab.behavior.trace?.last==="Return"')
    await click('[data-node="Return"]')
    if(before){
        assert.equal(await script('document.querySelector("#ai-speed").value'),'9')
        await set('#ai-speed',7)
        await until('core.modified().length===1')
        await click('#undo')
        await until('!core.modified().length')
        assert.deepEqual(await state(),before.behavior)
    }else{
        await screen('Behavior')
        await set('#ai-speed',9)
        await save()
    }
    const behavior=await state()
    await evaluate('await api.openAbilities()')
    await until('app.tab.abilities?.sim?.tick===0')
    await click('.ab-entry')
    if(before){
        assert.deepEqual(await state(),before.abilities)
        assert.equal(await script('document.querySelector("#ability-id").value'),'Sprint')
        await click('[title="请求施放技能"]')
    }else{
        await set('#ability-id','Sprint')
        await set('#ability-cost',15)
        await save()
        await click('[title="Request ability"]')
        assert.doesNotMatch(await script('document.querySelector(".ab-editor").innerText'),/\p{Script=Han}/u)
        assert.doesNotMatch(await script('document.querySelector("#inspector").innerText'),/\p{Script=Han}/u)
        await screen('Abilities')
    }
    assert.equal(await script('app.tab.abilities.sim.read("attribute","Energy")'),85)
    assert.equal(await script('app.tab.abilities.sim.read("fired","Sprint")'),1)
    assert(await script('!core.modified().length'))
    return {logic,behavior,abilities:await state()}
}
