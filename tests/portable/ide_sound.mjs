import {processors} from './ide_processors.mjs'
import assert from 'node:assert/strict'
import {setTimeout as wait} from 'node:timers/promises'
import {browser} from './chrome.mjs'

import {selection,wave,trim,mix,envelope} from '../../editor/ide/web/audio-data.js'

const tracks=[Float32Array.of(0,1,.5,0,-1,-1,0,0),Float32Array.of(0,0,1,-1,-1,-1,1,0)]
const all=selection(tracks)
const cut={...all,...trim(tracks,all),mono:true,rise:2,fall:2}
assert.deepEqual([cut.start,cut.end],[1,7])
const out=mix(tracks,cut)
assert.deepEqual([...out.channels[0]],[0,.375,-.5,-1,-.5,0])
assert.equal(out.peak,1)
assert(mix(tracks,{...cut,db:6},true).peak>1.98)
for(const field of [{start:-1},{end:0},{end:9},{rise:12},{fall:1.5},{db:NaN}]){
    assert.throws(()=>mix(tracks,{...all,...field}))
}
assert.throws(()=>trim([new Float32Array(8)],all))
assert.throws(()=>wave([tracks[1],new Float32Array(1)]))
assert.throws(()=>wave([Float32Array.of(NaN)]))
const stereo=new DataView(wave(tracks))
assert.deepEqual([stereo.byteLength,stereo.getUint16(22,true),stereo.getUint32(24,true)],[76,2,48000])
assert.deepEqual([0,1,2,3,4,5,6,7].map(i=>stereo.getInt16(44+i*2,true)),[0,0,32767,0,16384,32767,0,-32768])
const data=Float32Array.from({length:2347},(_,i)=>Math.sin(i*.7))
const lookup=envelope(data)
for(let i=0;i<data.length;i+=3)for(const n of [1,14,127,128,129,365,1260]){
    const end=Math.min(data.length,i+n),window=data.subarray(i,end)
    assert.deepEqual(lookup(i,end),[Math.min(...window),Math.max(...window)])
}
const url=process.argv[2]
if(url)await browser(false,async({call,script,errors})=>{
    const evaluate=body=>script('(async()=>{'+body+'})()')
    async function until(test){
        for(let i=0;i<400;i++){
            assert.deepEqual(errors,[])
            if(await script(test))return
            await wait(100)
        }
        throw Error(test+'\n'+(await script('document.body.innerText')).slice(-860))
    }
    const click=sel=>script('document.querySelector('+JSON.stringify(sel)+').click()')
    const open=path=>evaluate('await api.open('+JSON.stringify(path)+')')
    for(const key of ['Page','Runtime','Log'])await call(key+'.enable')
    await call('Emulation.setDeviceMetricsOverride',{width:1250,height:840,mobile:false,deviceScaleFactor:1})
    await call('Page.navigate',{url})
    await until('document.body?.dataset.ready==="true"')
    await evaluate("const core=await import('./core.js');window.api=core.act;window.app=core.state")
    await until('!!app.scene')
    if(process.argv[3]==='tour'){
        await click('#project')
        await click('#popup [title="项目库 · 新建与导入"]')
        await until('!!document.querySelector("dialog.collection[open]")')
        await click('[data-new=motion]')
        await until('!!document.querySelector("#modal[open] input")')
        await call('Input.insertText',{text:'Waves'})
        await click('#modal [data-answer=yes]')
        await wait(400)
        await until('document.body?.dataset.ready==="true"&&document.querySelector("#title")?.textContent==="Waves"')
        await evaluate("const core=await import('./core.js');window.api=core.act;window.app=core.state")
        await until('!!app.scene')
    }
    await evaluate("const {wave}=await import('./audio-data.js');const data=new Float32Array(48000);"+
        "for(let i=4800;i<43200;i++)data[i]=.25;const file=new File([wave([data,data])],'Studio.wav',{type:'audio/wav'});"+
        "await api.upload([file],'assets');await api.open('assets/Studio.wav')")
    await until('!!document.querySelector("#audio-trim")')
    await click('#audio-trim')
    await click('#audio-mono')
    await click('#audio-normalize')
    await evaluate("for(const name of ['rise','fall']){const f=document.getElementById('audio-'+name);f.value=20;f.onchange()}")
    const values=await script('app.tab.audio.cut')
    assert.deepEqual(values,{start:4800,end:43200,db:11.04,rise:960,fall:960,mono:true})
    await click('[aria-label=撤销剪辑]')
    assert.equal(await script('app.tab.audio.cut.fall'),0)
    await click('[aria-label=重做剪辑]')
    assert.equal(await script('app.tab.audio.cut.fall'),960)
    await click('#audio-play')
    await until('document.querySelector("#audio-play").getAttribute("aria-pressed")==="true"')
    await click('[aria-label="回到选段起点"]')
    await call('Emulation.setDeviceMetricsOverride',{width:360,height:802,mobile:true,deviceScaleFactor:1})
    await wait(250)
    assert(await script('Array.from(document.querySelectorAll(".a-body,.a-head")).every(f=>f.scrollWidth<=f.clientWidth+1)'))
    await click('#audio-save')
    await until('!!document.querySelector("dialog[open] input")')
    const path='assets/Studio 剪辑.wav'
    await click('#modal [data-answer=yes]')
    await until('app.tab.path==="'+path+'"&&!!document.getElementById("audio-play")')
    assert.equal(await script('app.tab.audio.total'),38400)
    await click('#audio-cue')
    await until('!!document.querySelector("#popup button")')
    await click('#popup button')
    await until('!!app.tab.sequence?.data.speech?.length')
    assert.deepEqual(await script('app.tab.sequence.data.speech'),[[0,'Studio 剪辑.wav',0,1]])
    /** Detect one sample of overlap, navigate to the offending cue, and clear it after repair. */
    await evaluate('app.tab.sequence.apply(g=>{g.speech.push([.79998,"Studio 剪辑.wav",0,1])})')
    await until('!document.getElementById("cut-audio-error").hidden')
    assert.match(await script('document.getElementById("cut-audio-error").textContent'),/重叠/)
    await click('#cut-audio-error')
    assert.equal(await script('app.tab.cutPick.index'),0)
    assert.match(await script('(async()=>{try{await app.tab.sequence.export()}catch(e){return e.message}})()'),/重叠/)
    await evaluate('app.tab.sequence.apply(g=>{g.speech.pop()});await app.tab.sequence.checkAudio()')
    await until('document.getElementById("cut-audio-error").hidden')
    await evaluate('window.starts=[];const fn=AudioBufferSourceNode.prototype.start;'+
        'AudioBufferSourceNode.prototype.start=function(...args){starts.push([this.buffer.length,...args]);return fn.apply(this,args)};'+
        'await app.tab.sequence.seek(.25)')
    await click('#cut-play')
    await until('starts.length>0')
    const [first]=await script('window.starts')
    assert.equal(first[0],38400)
    assert(Math.abs(first[2]-.25)<.02&&Math.abs(first[3]-.55)<.02)
    if(await script('document.getElementById("cut-play").getAttribute("aria-pressed")==="true"'))await click('#cut-play')
    /** Create and edit all non-dialogue lanes through the actual inspector. */
    await call('Emulation.setDeviceMetricsOverride',{width:1250,height:840,mobile:false,deviceScaleFactor:1})
    await evaluate('await app.tab.sequence.seek(0)')
    await wait(250)
    const addLane=async title=>{
        await click('#cut-roll [aria-label="添加轨道"]')
        await click('#popup [title="'+title+'"]')
    }
    async function apply(fields){
        await evaluate('const form=document.getElementById("cut-apply").form;'+
            'for(const [key,v] of Object.entries('+JSON.stringify(fields)+')){'+
            'const el=form.elements["film-"+key];if(typeof v==="boolean")el.checked=v;else el.value=v}'+
            'form.onchange()')
        await click('#cut-apply')
    }
    for(const [kind,title,offset] of [['music','音乐',.1],['effects','音效',.2],['ambience','环境声',.3]]){
        await addLane(title)
        await apply({1:'Studio 剪辑.wav',2:1,3:offset,4:.25,5:.1,6:.1,7:true})
        assert.deepEqual(await script('app.tab.sequence.data.'+kind),[[0,'Studio 剪辑.wav',1,offset,.25,.1,.1,true]])
    }
    await addLane('混音自动化')
    await click('#modal .choice')
    await apply({1:.5,2:'smooth'})
    assert.deepEqual(await script('app.tab.sequence.data.mix'),[['master',[[0,.5,'smooth']]]])
    await processors({click,script,evaluate,call,until})
    await evaluate('window.starts=[];await app.tab.sequence.seek(.25)')
    await click('#cut-play')
    await until('starts.length>=4')
    const voices=await script('window.starts')
    assert.equal(voices.length,4)
    for(const [i,[frames,at,offset,length]] of voices.entries()){
        assert.equal(frames,38400)
        assert(Math.abs(at-voices[0][1])<.02)
        assert(Math.abs(offset-.25-.1*i)<.02&&Math.abs(length-(i?.75:.55))<.02)
    }
    await click('#cut-sound')
    assert.equal(await script('document.getElementById("cut-sound").getAttribute("aria-pressed")'),'false')
    await evaluate('app.tab.sequence.pause()')
    await evaluate('await api.save(true)')
    await open(path)
    await until('!!document.querySelector(".a-head [aria-label=录制新音频]")')
    await evaluate('const device=navigator.mediaDevices,acquire=device.getUserMedia.bind(device);'+
        'window.tracks=[];device.getUserMedia=async arg=>{const stream=await acquire(arg);'+
        'tracks.push(...stream.getTracks());return stream}')
    for(const save of [false,true]){
        await click('.a-head [aria-label=录制新音频]')
        await until('!!document.querySelector("#take-start")')
        assert.equal(await script('tracks.length'),+save)
        await click('#take-start')
        await until('!document.querySelector("#take-stop").disabled&&+document.querySelector("#modal .a-time").innerText>.1')
        if(save){
            await click('#take-stop')
            await until('!document.getElementById("take-save").disabled')
            await click('#take-save')
            await until('app.tab.path==="assets/录音.wav"&&!!document.getElementById("audio-play")')
        }else{
            await click('#modal .modal-header button')
            await until('!document.getElementById("modal").open')
            assert(!await script('app.files.has("assets/录音.wav")'))
        }
        await until('tracks.every(t=>t.readyState==="ended")')
    }
},true)
