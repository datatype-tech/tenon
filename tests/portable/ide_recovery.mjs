import assert from 'node:assert/strict'
import {setTimeout as wait} from 'node:timers/promises'
import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {concurrentRecovery} from './ide_windows.mjs'
import {testCoedit} from './ide_coedit.mjs'
import {testTeam} from './ide_team.mjs'
import {testPaint} from './ide_paint.mjs'
import {hud} from './ide_hud.mjs'
import {testGrid} from './ide_partition.mjs'
import {testLandscape} from './ide_landscape.mjs'
import {testPhysics} from './ide_physics.mjs'
import {testEffects} from './ide_effects.mjs'
import {testMatch} from './ide_match.mjs'
import {testBalance} from './ide_balance.mjs'
import {testRig} from './ide_rig.mjs'
import {testPeers} from './ide_peers.mjs'
import {testWalk} from './ide_walk.mjs'
import {testWorld} from './ide_world.mjs'
import {testPaged} from './ide_paged.mjs'
import {testNative} from './ide_native.mjs'
import {testAbilities} from './ide_abilities.mjs'
import {testBehavior} from './ide_behavior.mjs'
import {testValues} from './ide_values.mjs'
import {testFilmChannels} from './ide_film_channels.mjs'
import {testVariant} from './ide_variant.mjs'
import {testTexture} from './ide_texture.mjs'
import {testGraphInputs} from './ide_graph_inputs.mjs'
import {testSurfaceSignals} from './ide_surface_signals.mjs'
import {testReports} from './ide_device_reports.mjs'
import {testMaterialLayers} from './ide_material_layers.mjs'
import {testInstances} from './ide_instances.mjs'
import {testHistory} from './ide_history.mjs'
import {testFunctions} from './ide_functions.mjs'
import {testLogic} from './ide_logic.mjs'
import {browser,reload} from './chrome.mjs'

const [url,mode,,project]=process.argv.slice(2)
await browser(true,async({call,script,errors,newPage})=>{
    for(const name of ['Page','Runtime','Log'])await call(name+'.enable')
    const evaluate=body=>script('(async()=>{'+body+'})()')
    const text=()=>script('core.textOf(app.tab)')
    const click=selector=>script('document.querySelector('+JSON.stringify(selector)+').click()')
    async function until(test,attempts=240){
        for(let i=0;i<attempts;i++){
            assert.deepEqual(errors,[])
            if(await script(test))return
            await wait(50)
        }
        throw Error('Waiting for '+test+'\n'+(await script('document.body.innerText')).slice(-950))
    }
    async function ready(){
        await until('document.body?.dataset.ready==="true"')
        await evaluate("window.core=await import('./core.js');window.api=core.act;window.app=core.state;"+
            "window.edit=await import('./editor.js');window.journal=await import('./drafts.js')")
    }
    async function reopen(){
        const timer=setInterval(()=>call('Page.handleJavaScriptDialog',{accept:true}).catch(()=>{}),80)
        try{await reload(call);await ready()}finally{clearInterval(timer)}
    }
    async function pause(route){
        await evaluate('const route='+JSON.stringify(route)+';const request=window.fetch;'+
            'window.fetch=async(...args)=>{const r=await request(...args);'+
            'if(String(args[0]).endsWith(route)){window.fetch=request;await new Promise(done=>window.reply=done)}return r}')
    }
    const replace=value=>evaluate('edit.replace(app.tab,'+JSON.stringify(value)+')')
    const answer=value=>click('#modal [data-answer="'+value+'"]')
    if(mode==='hud_view')await call('Emulation.setDeviceMetricsOverride',
        {width:1560,height:930,mobile:false,deviceScaleFactor:1})
    await call('Page.navigate',{url})
    await ready()
    if(mode==='coedit')return testCoedit({click,script,evaluate,until,call,project,url,newPage,errors})
    if(mode==='team')return testTeam({click,script,evaluate,until,call,project})
    if(['film_channels','film_inputs','film_variants','film_collections'].includes(mode))
        return testFilmChannels({click,script,evaluate,until,call,project,errors},mode)
    if(mode==='texture')return testTexture({click,script,evaluate,until,call,project,errors})
    if(mode==='variant')return testVariant({click,script,evaluate,until,call,project,errors})
    if(mode==='graph_inputs')return testGraphInputs({click,script,evaluate,until,call,project,errors})
    if(mode==='surface_signals')return testSurfaceSignals({click,script,evaluate,until,call,project,errors})
    if(mode==='paint')return testPaint({click,script,evaluate,until,call,project})
    if(mode==='hud_view')return hud({click,script,evaluate,until,call})
    if(mode==='partition')return testGrid({click,script,evaluate,until,call,project,errors})
    if(mode==='landscape')return testLandscape({click,script,evaluate,until,call,project,errors})
    if(mode==='physics')return testPhysics({click,script,evaluate,until,call,project,errors})
    if(mode==='effects')return testEffects({click,script,evaluate,until,call,project,errors})
    if(mode==='match')return testMatch({click,script,evaluate,until,call,project,errors})
    if(mode==='balance')return testBalance({click,script,evaluate,until,call,project,errors})
    if(mode==='rig')return testRig({click,script,evaluate,until,call,project})
    if(mode==='peers')return testPeers({click,script,evaluate,until,call})
    if(mode==='walk')return testWalk({click,script,evaluate,until,call,project,errors})
    if(mode==='world')return testWorld({click,script,evaluate,until,call,project})
    if(mode==='paged')return testPaged({click,script,evaluate,until,call,errors})
    if(mode==='native')return testNative({click,script,evaluate,until,call})
    if(mode==='values')return testValues({click,script,evaluate,until,call,project,errors})
    if(mode==='device_reports')return testReports({click,script,until,call,errors})
    if(mode==='material_layers')return testMaterialLayers({click,script,evaluate,until,call,project,errors})
    if(mode==='instances')return testInstances({click,script,evaluate,until,call,project,errors})
    if(mode==='history')return testHistory({click,script,evaluate,until,call,project,errors})
    if(mode==='functions')return testFunctions({click,script,evaluate,until,call,project})
    if(mode==='abilities')return testAbilities({click,script,evaluate,until,call,project,errors})
    if(mode==='behavior')return testBehavior({click,script,evaluate,until,call,project})
    await testLogic({click,script,evaluate,until,call,project})
    const base='位置\n速度\n朝向\n'
    await evaluate('await core.api("create",{path:"notes.txt",text:'+JSON.stringify(base)+'});'+
        'await api.refresh();await api.open("notes.txt");window.owned=app.tab')
    await pause('api/rename')
    await evaluate('window.moving=api.rename(core.file("notes.txt"),"moved.txt")')
    await until('!!window.reply')
    const local='位置\n速度 4\n朝向\n'
    await replace(local)
    await evaluate('window.reply();window.reply=null;await moving')
    assert(await script('app.tab===owned&&app.tab.path==="moved.txt"&&core.dirty(owned)'))
    assert.equal(await text(),local)
    assert.equal(await evaluate('return !!await journal.recover("notes.txt")'),false)
    assert.equal(await evaluate('return (await journal.recover("moved.txt")).text'),local)
    const file=join(project,'moved.txt')
    assert.equal(await readFile(file,'utf8'),base)
    await script('edit.undo()')
    assert.equal(await text(),base)
    await script('edit.undo(true)')
    assert.equal(await text(),local)

    /** Reload before the debounce interval. Preserve the common ancestor even after a second reload. */
    const typed=local.replace('4','5')
    await replace(typed)
    const remote='位置 8\n速度\n朝向\n'
    await writeFile(file,remote)
    await reopen()
    assert.equal(await text(),typed)
    assert(await script('app.tab.conflict'))
    await replace(typed+'新增\n')
    await reopen()
    assert(await script('app.tab.conflict'))
    await evaluate('window.compare=api.checkDisk(app.tab,true)')
    await until('!!document.querySelector("#modal [data-answer=merge]")')
    await answer('merge')
    await until('!!document.querySelector(".merge-result")')
    const combined='位置 8\n速度 5\n朝向\n新增\n'
    assert.equal(await script('document.querySelector(".merge-result").value'),combined)
    await answer('apply')
    await evaluate('await window.compare')
    assert.equal(await text(),combined)
    assert.equal(await readFile(file,'utf8'),remote)
    assert(await script('!app.tab.conflict&&core.dirty(app.tab)'))
    await evaluate('await api.save()')
    assert.equal(await readFile(file,'utf8'),combined)

    /** A competing line must be resolved explicitly. */
    await replace(combined.replace('5','6'))
    await writeFile(file,combined.replace('5','7'))
    await evaluate('window.compare=api.checkDisk(app.tab,true)')
    await until('!!document.querySelector("#modal [data-answer=merge]")')
    await answer('merge')
    await until('document.querySelector("#modal [data-answer=apply]")?.disabled')
    await click('.merge-panel [title="采用草稿"]')
    await answer('apply')
    await evaluate('await window.compare')
    assert.equal(await text(),combined.replace('5','6'))

    /** Completing an older save must leave a newer keystroke dirty and recoverable. */
    await pause('api/save')
    await evaluate('window.pending=api.save()')
    await until('!!window.reply')
    await replace('更新\n')
    assert.equal(await evaluate('reply();return await pending'),false)
    assert.equal(await text(),'更新\n')
    assert.equal(await readFile(file,'utf8'),combined.replace('5','6'))
    assert.equal(await evaluate('return (await journal.recover("moved.txt")).text'),'更新\n')
    await evaluate('await api.close(app.tab,true);await api.open("moved.txt")')
    await wait(350)
    assert.equal(await text(),combined.replace('5','6'))
    assert.equal(await evaluate('return !!await journal.recover("moved.txt")'),false)
    await concurrentRecovery({url,newPage,script,evaluate,replace,until,answer,click,file,reopen})
})
