import assert from 'node:assert/strict'
import {writeFile} from 'node:fs/promises'
import {join} from 'node:path'

/** Exercise the same Worklet module as the live timeline, without an audio output device. */
async function compareWorklet(evaluate){
    for(const routed of [0,1,2]){
    const error=await evaluate(`
        const routed=${routed}
        const rows=routed?[['gain',0,-18]]:app.tab.sequence.data.processors
        const {compileProcessors}=await import('./processor-dsp.js')
        const size=22103,ctx=new OfflineAudioContext(2,size,48000)
        await ctx.audioWorklet.addModule(new URL('./processor-worklet.js',location.href))
        const node=new AudioWorkletNode(ctx,'tenon-master',{channelCount:2,channelCountMode:'explicit',
            outputChannelCount:[2],processorOptions:rows})
        const sound=ctx.createBuffer(2,size,48000)
        const l=sound.getChannelData(0),r=sound.getChannelData(1)
        l[8]=.8;r[32]=-.16;r[913]=.55
        const a=new Float32Array(size),b=new Float32Array(size)
        compileProcessors(rows)(l,r,a,b)
        const source=ctx.createBufferSource()
        source.buffer=sound
        if(routed){
            const bus=[['gain',0,18]]
            const keys=routed===2?['dialogue','effects']:[]
            if(keys.length)bus.push(['duck',1,'dialogue',-42,5,.2,13],['duck',2,'effects',-27,3,2,20])
            const route=new AudioWorkletNode(ctx,'tenon-master',{channelCount:2,channelCountMode:'explicit',
                numberOfInputs:1+keys.length,outputChannelCount:[2],processorOptions:{rows:bus,master:false,bus:'music',keys}})
            const stems={}
            for(const [i,key] of keys.entries()){
                const keyBuffer=ctx.createBuffer(2,size,48000)
                const trigger=ctx.createBufferSource()
                trigger.buffer=keyBuffer
                stems[key]=[keyBuffer.getChannelData(0),keyBuffer.getChannelData(1)]
                stems[key][1-i].fill(.35,4+i*128,281+i*64)
                stems[key]=stems[key].map(array=>array.slice())
                trigger.connect(route,0,i+1)
                trigger.start()
            }
            compileProcessors(bus,false,'music')(l,r,a,b,stems)
            if(routed===1&&a[8]<=1)throw Error('clamped before master')
            if(routed===2&&a[8]>=1)throw Error('sidechain failed to attenuate')
            compileProcessors(rows)(a,b,a,b)
            source.connect(route).connect(node)
        }else source.connect(node)
        node.connect(ctx.destination)
        source.start()
        const output=await ctx.startRendering()
        let error=0
        for(const [i,buf] of [a,b].entries()){
            const actual=output.getChannelData(i)
            for(let j=0;j<size;j++)error=Math.max(error,Math.abs(buf[j]-actual[j]))
        }
        return error
    `)
    assert(error<1e-6,error)
    }
}

export async function processors({click,script,evaluate,call,until}){
    const shot=async name=>{
        if(!process.env.TENON_EDITOR_SHOTS)return
        const {data}=await call('Page.captureScreenshot',{format:'png'})
        await writeFile(join(process.env.TENON_EDITOR_SHOTS,'processor-'+name+'.png'),Buffer.from(data,'base64'))
    }
    const resize=(width,height)=>call('Emulation.setDeviceMetricsOverride',{width,height,mobile:false,deviceScaleFactor:1})
    const open=async()=>{
        await click('#cut-processors')
        await until('!!document.querySelector("#modal.processor-dialog[open]")')
    }
    const control=label=>'#modal [aria-label="'+label+'"]'
    const ready='!!document.querySelector("#modal .processor-monitor button:enabled")'
    await evaluate('await app.tab.sequence.seek(0)')
    await open()
    await click('[data-insert=hall]')
    await until(ready)
    await until('!document.querySelector("#modal .processor-level").textContent.includes("∞")')
    assert.equal(await script('document.querySelectorAll("[data-processor]").length'),5)
    assert.equal(await script('document.querySelectorAll(".processor-stack path").length'),6)
    const duration=ms=>evaluate('const f=document.querySelector(".processor-param input[type=number]");'+
        'f.value='+ms+';f.dispatchEvent(new Event("input"))')
    await duration(1500)
    assert(await script('document.querySelector("#modal [data-answer=apply]").disabled'))
    assert(await script('document.querySelector(".processor-buses [data-bus=dialogue]").disabled'))
    await duration(93)
    await until(ready)
    await until('document.getElementById("toast").hidden')
    await shot('hall')
    const bus=async key=>{
        await click('.processor-buses [data-bus='+key+']')
        await until(ready)
        assert.equal(await script('document.querySelector(".processor-buses [aria-pressed=true]").dataset.bus'),key)
    }
    await bus('music')
    await click('[data-insert=parallel]')
    const change=async(label,value)=>evaluate('const f=document.querySelector('+
        JSON.stringify(control(label))+');f.value='+JSON.stringify(value)+';f.dispatchEvent(new Event("change"))')
    await change('处理节点类型','duck')
    await click(control('添加处理节点'))
    await until(ready)
    assert.equal(await script('document.querySelector("#modal .processor-links select:last-child").value'),'dialogue')
    await change('侧链','effects')
    await until(ready)
    await change('侧链','dialogue')
    await until(ready)
    await shot('sidechain')
    await bus('effects')
    await click('[data-insert=hall]')
    await bus('ambience')
    await click('[data-insert=voice]')
    await bus('dialogue')
    await click('[data-insert=voice]')
    await until(ready)
    await until('!document.querySelector("#modal .processor-level").textContent.includes("∞")')
    await shot('buses')
    await bus('master')
    assert(await script('document.querySelector("#modal option[value=duck]").disabled'))
    assert.equal(await script('document.querySelectorAll("[data-processor]").length'),5)
    await click(control('试听原声'))
    await until('!!document.querySelector(".processor-monitor [aria-pressed=true]")')
    await click(control('试听处理结果'))
    await click('#modal [data-answer=apply]')
    await until('app.tab.sequence?.data.processors?.[1]?.[2]===93')
    const applied='app.tab.sequence?.data.inserts'
    assert.deepEqual(await script(applied+'.map(([id,rows])=>[id,rows.length])'),
        [['music',5],['effects',5],['ambience',4],['dialogue',4]])
    assert.deepEqual(await script(applied+'[0][1][4]'),['duck',4,'dialogue',-18,3,8,120])
    await compareWorklet(evaluate)
    await evaluate('(await import("./editor.js")).undo()')
    await until('!app.tab.sequence?.data.processors&&!app.tab.sequence?.data.inserts')
    await evaluate('(await import("./editor.js")).undo(true)')
    await until('app.tab.sequence?.data.processors?.[1]?.[2]===93')
    await open()
    await bus('music')
    await resize(390,844)
    await until('document.getElementById("modal").clientWidth<390')
    assert(await script('document.getElementById("modal").scrollWidth<=390'))
    await shot('sidechain-mobile')
    await resize(1250,840)
    await bus('effects')
    await click('[data-processor="1"]')
    await click(control('移除处理节点'))
    assert.equal(await script('document.querySelectorAll("[data-processor]").length'),4)
    await click(control('添加处理节点'))
    await click('[data-insert=voice]')
    await until(ready)
    await resize(390,844)
    await until('document.getElementById("modal").clientWidth<390')
    assert(await script('document.getElementById("modal").scrollWidth<=390'))
    await shot('buses-mobile')
    await resize(1250,840)
    await click('#modal [data-answer=""]')
    await until('!document.getElementById("modal").open')
    assert.equal(await script('app.tab.sequence.data.processors[1][2]'),93)
    assert.equal(await script(applied+'[1][1][1][2]'),128)
    console.log('Four buses, master, channel peaks, undo, bypass, mobile, sidechains, 132,618 AudioWorklet samples OK')
}
