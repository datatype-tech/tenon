import assert from 'node:assert/strict'
import {setTimeout as wait} from 'node:timers/promises'
import {writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {browser} from './chrome.mjs'
import {previewServer} from './preview-server.mjs'

/** Test concurrent touch controls through a real player. Verify replay bytes as well as labels. */
const root=process.argv[2],remote=/^https?:\/\//.test(root)
const host=remote?null:await previewServer(root)
const site=host?.url||root
const out=process.env.TENON_EDITOR_SHOTS
try{
    await browser(false,async({call,script,errors})=>{
        for(const domain of ['Page','Runtime','Log'])await call(domain+'.enable')
        await call('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5})
        const resize=(width,height)=>call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:true})
        const gesture=(type,...touchPoints)=>call('Input.dispatchTouchEvent',{type,touchPoints})
        const capture=async label=>{
            if(!out)return
            const img=await call('Page.captureScreenshot',{format:'png'})
            await writeFile(join(out,'flux-touch-'+label+'.png'),Buffer.from(img.data,'base64'))
        }
        const state=()=>script('({...document.querySelector("#tenon-game")?.dataset})')
        const until=async ok=>{
            const start=Date.now()
            let data={}
            while(Date.now()-start<100000){
                assert.deepEqual(errors,[])
                data=await state()
                if(data.state==='error')throw Error(await script('document.body.innerText'))
                if(ok(data))return data
                await wait(30)
            }
            throw Error(JSON.stringify(data))
        }
        const click=id=>script('document.getElementById("'+id+'").click()')
        const buttons=()=>script('Array.from(document.querySelectorAll(".touch button"),(btn,i)=>{'+
            'const r=btn.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2,id:i+1,label:btn.title}})')
        await resize(784,393)
        const args='?width=640&height=360&rays=320&workers=1&lang=zh&renderer=software&fx=1&no-audio=1&ticks=78&record=1'
        await call('Page.navigate',{url:site+args})
        await until(d=>+d.ticks>=2)
        await click('freeze')
        await wait(240)
        const start=+(await state()).ticks
        assert(start>0&&start<30,start)
        const keys=await buttons()
        assert.deepEqual(keys.map(b=>b.label),['向左','向右','护盾冲击','开火'])
        for(const {x,y,id} of keys)assert(x>0&&x<784&&y>0&&y<393,id)
        const [,right,nova,fire]=keys.map(({x,y,id})=>({x,y,id}))
        const step=async n=>{
            let t=+(await state()).ticks
            for(let i=0;i<n;i++){
                await click('frame')
                await until(d=>+d.ticks===t+1)
                t++
            }
            return t
        }
        await capture('ready')
        await gesture('touchStart',fire)
        await step(12)
        await gesture('touchStart',fire,right)
        await step(1)
        await gesture('touchStart',fire,right,nova)
        const fired=await step(1)
        assert.equal((await state()).input,'touch')
        await step(11)
        await capture('shield')
        await gesture('touchCancel')
        const stop=await step(1)
        for(const [width,height] of [[568,320],[360,780]]){
            await resize(width,height)
            await step(1)
            for(const {x,y,id} of await buttons())assert(x>0&&x<width&&y>0&&y<height,id)
            await capture(width)
        }
        await click('freeze')
        const final=await until(d=>d.state==='complete')
        assert.match(final.result,/Flux Core .*78 ticks .*hits [4-9] .*peak 3 /)
        const tape=await script('localStorage.getItem(Object.keys(localStorage).find(k=>k.endsWith("replay.tnr")))')
        const [header,...rows]=tape.trim().split('\n')
        assert.equal(header,'TENON 1 60')
        const commands=[]
        for(const row of rows){
            const event=Number(row.split(' ')[0])
            const code=event%16646400
            for(let i=0;i<Math.floor(event/16646400);i++)commands.push([code%255-127,Math.floor(code/65025)])
        }
        console.log('Flux Core touch inputs',JSON.stringify({start,fired,stop,result:final.result}))
        assert.equal(commands.length,78)
        assert.deepEqual(commands[fired-1],[127,3])
        assert.deepEqual(commands[stop-1],[0,0])
    })
}finally{host?.close()}
