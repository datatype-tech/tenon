import assert from 'node:assert/strict'
import {writeFile} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'
import {setTimeout as wait} from 'node:timers/promises'
import {browser} from './chrome.mjs'

/** Read the game's Bid variables after real touch and keyboard events. */
const [site,shot]=process.argv.slice(2)
const location=/^https?:/.test(site)?new URL(site):pathToFileURL(site)
location.search='?lang=en&no-audio=1&width=384&rays=158&renderer=software&watch=lantern'
await browser(false,async({call,script,errors})=>{
    for(const domain of ['Page','Runtime','Log'])await call(domain+'.enable')
    await call('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5})
    await call('Emulation.setDeviceMetricsOverride',{width:844,height:390,deviceScaleFactor:1.5,mobile:true})
    await call('Page.navigate',{url:location.href})
    const state=()=>script(`(() => {
        const text=document.querySelector('#script-values')?.textContent||''
        if(!text)return {}
        const [line,...pairs]=text.split('\\n')
        const values=Object.fromEntries(pairs.map(row=>{const [name,x]=row.split('  ');return [name,JSON.parse(x)]}))
        return {...values,line,tick:+document.querySelector('canvas').dataset.scriptTick}
    })()`)
    const until=async(condition)=>{
        for(let i=0;i<300&&!errors.length;++i) {
            const values=await state()
            if(condition(values))return values
            await wait(50)
        }
        assert.fail(JSON.stringify({state:await state(),errors}))
    }
    const key=async(code)=>{
        for(const type of ['keyDown','keyUp'])await call('Input.dispatchKeyEvent',{type,code})
    }
    const touch=(type,...touchPoints)=>call('Input.dispatchTouchEvent',{type,touchPoints})
    const start=await until(s=>s.quay===7)
    assert.match(start.line,/lantern.*game\.bid:37/)
    assert.equal(start.x,0.65)
    const buttons=await script(`[...document.querySelectorAll('.touch button')].map(b=>{
        const r=b.getBoundingClientRect()
        return [b.title,{x:r.left+r.width/2,y:r.top+r.height/2}]
    })`)
    assert.deepEqual(buttons.map(b=>b[0]),['Left','Right','Jump'])
    for(const [,p] of buttons)assert(p.x>0&&p.y>0&&p.x<844&&p.y<390,JSON.stringify(buttons))
    if(shot){
        const {data}=await call('Page.captureScreenshot',{format:'png'})
        await writeFile(shot,Buffer.from(data,'base64'))
    }
    await touch('touchStart',buttons[0][1])
    await until(s=>s.lit===1)
    await touch('touchEnd')
    await touch('touchStart',buttons[2][1])
    await until(s=>s.height>0.2)
    await touch('touchEnd')
    await key('KeyP')
    const paused=await until(s=>s.paused)
    await key('KeyD')
    const held=await until(s=>s.tick>=paused.tick+6)
    assert.deepEqual([held.x,held.height],[paused.x,paused.height])
    await key('KeyR')
    const reset=await until(s=>s.lit===0&&!s.paused)
    assert.deepEqual([reset.x,reset.speed,reset.height],[0.65,0,0])
    assert.deepEqual(errors,[])
    console.log('Night Quay | touch, jump, first beacon, pause, restart OK')
})
