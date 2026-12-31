import assert from 'node:assert/strict'
import {writeFile} from 'node:fs/promises'
import {join} from 'node:path'

/** Launch both games via the real toolbar; observe the game's own network traffic. */
export async function testPeers({click,script,evaluate,until,call}){
    const shot=async name=>{
        if(!process.env.TENON_EDITOR_SHOTS)return
        const {data}=await call('Page.captureScreenshot',{format:'png'})
        await writeFile(join(process.env.TENON_EDITOR_SHOTS,'peers-'+name+'.png'),Buffer.from(data,'base64'))
    }
    const resize=(width,height)=>call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false})
    const apply=()=>click('#modal [data-answer="apply"]')
    const slider=(key,n)=>script('((el)=>{el.value='+n+';el.dispatchEvent(new Event("input"))})(core.$("peers-'+key+'"))')
    await resize(1512,988)
    await evaluate('app.settings.output="webgpu";app.settings.rays=192')
    await click('#run-options')
    await click('#popup [aria-label="多人试玩…"]')
    await until('!!core.$("peers-clients")')
    await script('core.$("peers-pilot").value="all"')
    await slider('lag',36)
    await slider('jitter',10)
    await slider('loss',10)
    await shot('settings')
    await apply()
    try{
        await until('app.playing&&document.querySelectorAll(".peer-cell iframe").length===2||app.job?.state==="error"',4200)
        if(!await script('app.playing'))throw Error(await script('app.job.log'))
        const started=Date.now()
        await until('[...document.querySelectorAll(".peer-cell")].every(c=>["frame","live"].includes(c.dataset.phase))',2400)
        const running=Date.now()
        console.log('Both clients initialized in',running-started,'ms')
        await until('document.querySelector(".peers")?.dataset.linked==="true"&&app.stats?.renderer==="webgpu"'+
            '&&+app.stats.completed>0&&[...document.querySelectorAll(".peer-cell")].every(c=>c.dataset.state==="online"'+
            '&&+c.dataset.ack>=10&&+c.dataset.dropped>=1)',1800)
        console.log('Rooms linked in',Date.now()-running,'ms')
        const address=await script('[...document.querySelectorAll(".peer-cell iframe")].map(f=>f.src)')
        assert.notEqual(address[0],address[1])
        await click('.peer-cell:last-child .peer-select')
        await until('document.querySelector(".peer-cell:last-child .peer-select").ariaPressed==="true"&&+app.stats?.frames>0')
        assert.equal(await script('app.stats.renderer'),'webgpu')
        await script('window.linkedFrames=[...document.querySelectorAll(".peer-cell")].map(c=>+c.dataset.completed||0)')
        await until('[...document.querySelectorAll(".peer-cell")].every((c,i)=>+c.dataset.completed>=linkedFrames[i]+2)',1800)
        await shot('desktop')
        await click('.peer-bar button')
        await until('core.$("modal").open')
        await slider('lag',158)
        await slider('loss',20)
        await apply()
        await until('document.querySelector(".peer-bar .mono").innerText.startsWith("158")')
        await resize(390,844)
        await until('[...document.querySelectorAll(".peer-cell")].every(c=>c.clientWidth>=220)')
        await shot('mobile')
        await click('.peer-cell:first-child .square')
        await until('document.querySelector(".peer-cell").dataset.state==="offline"')
        assert.equal(await script('document.querySelector(".peer-cell:last-child").dataset.state'),'online')
        await click('#stop')
        await until('!app.playing&&!document.querySelector(".peer-cell")')
        console.log('WebGPU peers linked; simulated loss, debug switch, live update, disconnect and stop OK')
    }catch(error){
        await shot('failure')
        console.error(await script('JSON.stringify([app.stats,app.logs.slice(-4),document.querySelector(".peers")?.innerText,'+
            '[...document.querySelectorAll(".peer-cell")].map(c=>({...c.dataset}))])'))
        throw error
    }
}
