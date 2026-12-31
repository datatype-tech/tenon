import assert from 'node:assert/strict'
import {readFile,writeFile,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {graphics} from './ide_graphics.mjs'

/** Confirm strict GPU mode, debugger suspension and independent scene builds on the real player. */
export async function player({call,script,click,until,evaluate,project,url}){
    await evaluate('app.settings.output="webgpu"')
    await graphics({click,evaluate,until,script,call},true)
    await click('[data-side="debug"]')
    await evaluate("await api.goto('game/meridian.bid',29,10)")
    await until('!!document.querySelector(".probe-marker[data-point=alignment]")')
    await click('.probe-marker[data-point=alignment]')
    await until('app.debug.mode==="break"&&app.debug.rule==="alignment"')
    const rule=value=>evaluate('const input=document.querySelector("#debug-pane input[type=text]");input.value='+
        JSON.stringify(value)+';input.oninput()')
    await rule('alignment:tick==')
    assert.equal(await script('api.validRule()'),false)
    await rule('alignment:tick==3')
    assert.equal(await script('api.validRule()'),true)
    await evaluate("await api.open('assets/Atrium.tnm','visual')")
    await click('#run')
    await until('app.stats?.renderer==="webgpu"&&app.stats.paused&&+app.stats.completed>0',1200)
    assert.deepEqual(await script('[app.stats.width,app.stats.height,app.stats.rays,app.stats.aa]'),[480,270,'216','fxaa'])
    assert.notEqual(await script('new URL(document.querySelector("#game iframe").src).origin'),new URL(url).origin)
    assert.equal(await script('app.samples.at(-1).tick'),3)
    assert.equal(await script('app.samples.at(-1).point'),'alignment')
    assert.equal(await script('app.samples.at(-1).values.locks'),0)
    await until('!!document.querySelector("#live-sample .sample-jump")')
    await click('#live-sample .sample-jump')
    await until('app.tab.path==="game/meridian.bid"&&!!document.querySelector(".probe-line")')
    assert(await script('document.querySelector(".probe-line").innerText.includes("trace.mark")'))
    assert(await script('!document.getElementById("game").hidden&&!!document.querySelector("#stage.split")'))
    const gameURL=await script('document.querySelector("#game iframe").src')
    const frame=Number(await script('app.stats.frames'))
    await click('#step')
    await until('Number(app.stats.frames)==='+String(frame+1))
    assert(await script('app.stats.paused&&app.tab.kind==="script"'))
    await click('#split')
    assert(await script('document.getElementById("game").hidden'))
    await click('#pause')
    await until('app.tab.kind==="player"')
    await until('!app.stats.paused')
    await click('#stop')
    await until('!document.querySelector("#game iframe")&&app.tab.kind==="scene"')
    await (await import('./ide_suspend.mjs')).suspend({call,click,evaluate,script,until,project})
    await rule("step:tick==3")
    /** This temporary project has already built its game. The scene viewer
     * must continue to work with a broken script, without touching that build. */
    const path=join(project,'main.bid'),previous=await readFile(path)
    const game=join(project,'build','web','game.wasm'),binary=await readFile(game)
    const page=join(project,'tenon.web.html')
    const template=await readFile(page).catch(error=>{if(error.code!=='ENOENT')throw error})
    try{
        await writeFile(path,'var main( => THIS DOES NOT COMPILE')
        await writeFile(page,'invalid template')
        for(const type of ['keyDown','keyUp'])await call('Input.dispatchKeyEvent',{type,key:'F5',code:'F5',modifiers:2})
        await until('app.playing&&app.stats?.renderer==="webgpu"&&app.stats.paused&&+app.stats.completed>0',1800)
        assert.equal(await script('app.job.level'),'assets/Atrium.tnm')
        assert.equal(await script('+app.stats.triangles'),await script('app.scene.model.triangles'))
        assert.equal(await script('app.samples.at(-1).tick'),3)
        assert.notEqual(await script('document.querySelector("#game iframe").src'),gameURL)
        assert.deepEqual(await readFile(game),binary)
        await click('#stop')
        await until('app.tab.kind==="scene"')
    }finally{
        await writeFile(path,previous)
        if(template)await writeFile(page,template)
        else await rm(page,{force:true})
    }
}
