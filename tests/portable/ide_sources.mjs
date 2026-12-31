import assert from 'node:assert/strict'

/** Set up three observers, change the winner and re-open the same partition without edits. */
export async function sources({world,zone,click,evaluate,script,shot,resize,until}){
    const original=await script('core.textOf(app.tab)')
    const change=(key,value)=>script('((el)=>{el.value='+JSON.stringify(value)+
        ';el.dispatchEvent(new Event("input"))})(document.querySelector(".stream-'+key+'"))')
    const gate=()=>script('document.querySelector(".stream-order .focus")?.textContent')
    const start=world.regions[zone],end=world.regions[Math.floor(world.regions.length/2)]
    const select='document.querySelector(".stream-source")'
    await click('.grid-simulate')
    assert((await gate()).includes(start.name))
    await change('vx',(end.x-start.x)/(world.lookahead??2))
    await change('vz',(end.z-start.z)/(world.lookahead??2))
    assert((await script('document.querySelector(".stream-order .lead").textContent')).includes(end.name))
    await click('.stream-controls button:first-of-type')
    await change('priority',240)
    assert((await gate()).includes(start.name))
    await click('.stream-activate')
    assert((await gate()).includes(world.regions[0].name))
    /** Reproduce a delayed asset event in the middle of editing the second source. */
    await script('window.priorSource='+select+';app.tab.refreshGrid();true')
    await until('window.priorSource!=='+select)
    assert.equal(await script(select+'.selectedIndex'),1)
    assert.equal(await script('document.querySelector(".stream-priority").valueAsNumber'),240)
    assert(await script('document.querySelector(".stream-activate").checked&&!document.querySelector(".stream-preview").hidden'))
    assert((await gate()).includes(world.regions[0].name))
    await click('.stream-activate')
    assert((await gate()).includes(start.name))
    await click('.stream-controls button:first-of-type')
    await change('x',world.regions.at(-3).x)
    await change('z',world.regions.at(-3).z)
    await change('priority',60)
    await change('vz',.45)
    await evaluate('const s='+select+';s.selectedIndex=0;s.dispatchEvent(new Event("change"))')
    assert.equal(await script(select+'.options.length'),3)
    if(process.env.TENON_EDITOR_SHOTS)await until('document.querySelector("#toast").hidden')
    await shot('sources')
    const code=await evaluate('const f=URL.createObjectURL;let file;try{'+
        'URL.createObjectURL=blob=>{file=blob;return f.call(URL,blob)};'+
        'await document.querySelector(".stream-save").onclick();return await file.text()'+
        '}finally{URL.createObjectURL=f}')
    assert.equal((code.match(/world\.source\(/g)||[]).length,3)
    assert.match(code,/return world;/)
    await resize(390,820)
    await until('document.querySelector(".grid-canvas").clientWidth<415')
    for(const selector of ['.grid-head','.grid-aside','.stream-preview'])
        assert(await script('((el)=>el.scrollWidth<=el.clientWidth+1)(document.querySelector("'+selector+'"))'),selector)
    await shot('sources-mobile')
    await click('.grid-simulate')
    await click('.grid-simulate')
    assert.equal(await script(select+'.options.length'),3)
    await click('.stream-controls button:last-of-type')
    assert.equal(await script(select+'.options.length'),2)
    await click('.grid-simulate')
    assert.equal(await script('core.textOf(app.tab)'),original)
}
