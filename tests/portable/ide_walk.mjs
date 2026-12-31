import assert from 'node:assert/strict'
import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'

/** Pick a position without changing the level or invoking game code. */
export async function testWalk({click,script,evaluate,until,call,project,errors}){
    const path=join(project,'assets/Stage.tnm')
    const source=await readFile(path,'utf8')
    await call('Emulation.setDeviceMetricsOverride',{width:1432,height:920,deviceScaleFactor:1,mobile:false})
    await evaluate('await api.open("assets/Stage.tnm","visual");app.settings.output="webgpu"')
    await until('app.scene?.path==="assets/Stage.tnm"&&core.$("frame").clientWidth>180')
    async function select(){
        await click('#run-options')
        await click('[role=menuitem][aria-label="点选落点后试玩"]')
        await until('core.$("frame").dataset.spawning==="yes"')
    }
    await select()
    await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'})
    await until('!core.$("frame").dataset.spawning')
    assert(!await script('app.playing'))
    await select()
    const [x,y]=await script('(()=>{const r=core.$("frame").getBoundingClientRect();'+
        'return [r.left+r.width*.82,r.top+r.height*.87]})()')
    await call('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',x,y,buttons:1,clickCount:1})
    await call('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',x,y,buttons:0,clickCount:1})
    try{
        await until('app.playing&&+app.stats?.completed>0||app.job?.state==="error"',5600)
        assert.equal(await script('app.job.state'),'done')
        assert.equal(await script('app.stats.renderer'),'webgpu')
        await until('+app.stats.ticks>1&&!!core.$("world-read")',800)
        await click('#world-read')
        await until('app.liveWorld?.path==="assets/Stage.tnm"',500)
        if(process.env.TENON_EDITOR_SHOTS){
            const {data}=await call('Page.captureScreenshot',{format:'png'})
            await writeFile(join(process.env.TENON_EDITOR_SHOTS,'walk-editor.png'),Buffer.from(data,'base64'))
        }
        await evaluate('await api.stop()')
        assert.equal(await readFile(path,'utf8'),source)
        assert.deepEqual(errors,[])
        console.log('Walk from viewport ray, cancel, WebGPU and scene snapshot OK')
    }catch(e){
        console.error(await script('JSON.stringify([app.logs.slice(-9),app.job?.log?.slice(-1000),app.stats])'))
        throw e
    }
}
