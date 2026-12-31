import assert from 'node:assert/strict'
import {writeFile} from 'node:fs/promises'
import {join} from 'node:path'

/** Check signed temporal drift against two small RGBA fixtures, including an alpha-only change. */
async function analytic(){
    const {residuals,frameMatch}=await import('./frame-score.js')
    const target=[25,50,100,255,7,5,3,0]
    const m=residuals(2)
    m.begin()
    m.add([22,54,100,255],target.slice(0,4))
    m.add([7,5,3,255],target.slice(4))
    const first=m.end(false)
    m.begin()
    m.add([28,46,100,255,7,5,3,255],target)
    const second=m.end(true)
    const ref={samples:Array.from({length:37},(_,index)=>({index,slot:0,slots:0}))}
    let checks=0
    for(let scale=2;scale<=6;scale++)for(let count=1;count<6;count++)for(let slot=1;slot<=count;slot++){
        const t=scale*4+scale*slot/(count+1)
        const actual=frameMatch({index:5,slot,slots:count},ref,scale)
        if(Number.isInteger(t)?actual?.index!==t:actual!==null)throw Error('Rounded a fractional presentation time')
        checks++
    }
    return {first,second,checks}
}

/** The test slot archive contains four consecutive images copied from an eight-frame real render. */
export async function scores({click,script,evaluate,until,call},shot){
    const {first,second,checks}=await evaluate('return await ('+analytic.toString()+')()')
    assert.equal(checks,75)
    assert.equal(first.changed,.5)
    assert.equal(first.mae,7/6)
    assert.equal(first.mse,25/6)
    assert.equal(first.peak,4)
    assert.equal(first.temporal,null)
    assert.equal(second.temporal,14/6)
    assert(Math.abs(first.psnr-10*Math.log10(65025*6/25))<1e-9)
    const compare=async factor=>{
        await evaluate('const e=document.querySelector(".frame-alignment");e.value="'+factor+'";e.dispatchEvent(new Event("change"))')
        await click('.frame-measure')
        await until('!document.querySelector(".frame-save-scores").disabled')
        return evaluate('const create=URL.createObjectURL;let record;try{'+
            'URL.createObjectURL=f=>{record=f;return create.call(URL,f)};'+
            'await document.querySelector(".frame-save-scores").onclick();return JSON.parse(await record.text())'+
            '}finally{URL.createObjectURL=create}')
    }
    await click('.frame-batch summary')
    const pair=await compare(0)
    assert.equal(pair.alignment,'same-phase')
    assert.equal(pair.summary.pairs,2)
    assert.equal(pair.generated,null)
    assert.equal(pair.skipped.length,2)
    assert.equal(pair.summary.transitions,0)
    assert.equal(pair.summary.worst,3)
    assert(pair.summary.mae>0)
    await click('.frame-worst')
    assert.equal(await script('document.querySelector(".frame-seek").value'),'3')
    assert.equal(pair.similarity.window,8)
    assert(pair.summary.ssim<1&&pair.summary.ssim>=-1)
    assert(pair.summary.worstBlock.mae>pair.summary.mae)
    await click('.frame-region summary')
    await evaluate('document.querySelector(".frame-region").scrollIntoView({block:"center"})')
    await until('document.querySelector(".frame-crop img")?.naturalWidth>0')
    const selection=async()=>{
        const box=await script('document.querySelector(".frame-crop").getBoundingClientRect().toJSON()')
        const pointer=(type,x,y,buttons)=>call('Input.dispatchMouseEvent',{type,button:'left',buttons,
            x:box.x+x*box.width,y:box.y+y*box.height,clickCount:1})
        await pointer('mousePressed',.79,.68,1)
        await pointer('mouseMoved',.36,.15,1)
        await pointer('mouseReleased',.36,.15,0)
    }
    await selection()
    assert(await script('document.querySelector(".frame-save-scores").disabled'))
    assert(await script('document.querySelector(".frame-heat").hidden'))
    const crop=await compare(0)
    const {x,y,w,h}=crop.region
    assert(x>200&&x<250&&y>35&&y<72&&w>250&&w<300&&h>160&&h<220,JSON.stringify(crop.region))
    const peak=crop.summary.worstBlock
    assert(peak.x>=x&&peak.x+peak.w<=x+w&&peak.y>=y&&peak.y+peak.h<=y+h)
    await evaluate('document.querySelector(".frame-batch").scrollIntoView({block:"center"})')
    if(process.env.TENON_EDITOR_SHOTS){
        await writeFile(join(process.env.TENON_EDITOR_SHOTS,'Test-Region.json'),JSON.stringify(crop,null,2))
    }
    await shot('region')
    await click('.frame-heat button:first-child')
    assert.equal(await script('document.querySelector(".frame-seek").valueAsNumber'),peak.position)
    await click('.frame-heat button:last-child')
    const block=await compare(0)
    assert.deepEqual(block.region,{x:peak.x,y:peak.y,w:peak.w,h:peak.h})
    assert.equal(block.rows.find(r=>r.position===peak.position).mae,peak.mae)
    const adjust=(key,n)=>script('((e)=>{e.value='+n+';e.dispatchEvent(new Event("change"))})(document.querySelector(".frame-coord-'+key+'"))')
    await adjust('w',1)
    await adjust('h',1)
    const single=await compare(0)
    assert.deepEqual(single.region,{x:peak.x,y:peak.y,w:1,h:1})
    await click('.frame-full')
    await click('.frame-region summary')
    const sparse=await compare(2)
    assert.equal(sparse.rendered.pairs,2)
    assert.equal(sparse.skipped.length,2)
    assert.equal(sparse.rows[1].reference.index,2)
    const dense=await compare(3)
    assert.equal(dense.scale,3)
    assert.equal(dense.summary.pairs,4)
    assert.equal(dense.generated.pairs,2)
    assert.equal(dense.summary.mae,0)
    assert.equal(dense.summary.ssim,1)
    assert.deepEqual(dense.region,{x:0,y:0,w:dense.width,h:dense.height})
    assert.equal(dense.summary.psnr,null)
    assert.equal(dense.summary.temporal,0)
    assert.equal(dense.summary.transitions,3)
    assert.deepEqual(dense.rows.map(row=>row.reference.index),[0,1,2,3])
    assert(!/blob:|data:|\.zip|\.tnm|\.png/.test(JSON.stringify(dense)))
    await click('.frame-thumb.generated')
    await until('document.querySelector(".native-picture.compare .gfx-original")?.textContent.includes("#2")')
    await evaluate('document.querySelector(".frame-batch").scrollIntoView({block:"nearest"})')
    if(process.env.TENON_EDITOR_SHOTS){
        await writeFile(join(process.env.TENON_EDITOR_SHOTS,'Test-Slot-Comparison.json'),JSON.stringify(dense,null,2))
    }
    await shot('score')
    await call('Emulation.setDeviceMetricsOverride',{width:390,height:785,deviceScaleFactor:1,mobile:true})
    await until('document.documentElement.clientWidth===390')
    await evaluate('document.querySelector(".frame-batch").scrollIntoView({block:"center"})')
    assert(await script('((d)=>d.scrollWidth<=d.clientWidth+1)(document.querySelector(".frame-import"))'))
    assert(await script('((d)=>d.scrollWidth<=d.clientWidth+1)(document.querySelector(".frame-scores"))'))
    await shot('score-mobile')
    await click('.frame-region summary')
    await compare(0)
    await evaluate('document.querySelector(".frame-region").scrollIntoView({block:"center"})')
    assert(await script('((d)=>d.scrollWidth<=d.clientWidth+1)(document.querySelector(".frame-import"))'))
    await shot('region-mobile')
    await click('.frame-region summary')
    await compare(3)
    await click('.frame-thumb.generated')
    await click('.frame-batch summary')
    await until('!document.querySelector(".native-picture.compare")')
    await call('Emulation.setDeviceMetricsOverride',{width:1340,height:900,deviceScaleFactor:1,mobile:false})
    console.log('Frame comparison · 75 phases, exact, skip, time delta, worst frame, JSON, mobile OK')
}
