import assert from 'node:assert/strict'
import {existsSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'

/** A 200 ms impulse train. At 48 kHz the first pulse should start exactly 3000
 * samples after seeking to 3.75 s in the six second film. */
function pulses(){
    const bytes=new Uint8Array(44+9600*2),header=new DataView(bytes.buffer)
    const text=(p,t)=>bytes.set(new TextEncoder().encode(t),p)
    const put=(p,v)=>header.setUint32(p,v,true),short=(p,v)=>header.setUint16(p,v,true)
    text(0,'RIFF');put(4,bytes.length-8);text(8,'WAVEfmt ');put(16,16);short(20,1);short(22,1)
    put(24,48000);put(28,96000);short(32,2);short(34,16);text(36,'data');put(40,bytes.length-44)
    for(let i=0;i<9600;i++)if(i%1920<64)header.setInt16(44+i*2,12000,true)
    return new File([bytes],'click.wav',{type:'audio/wav'})
}
export async function videos({click,evaluate,until,script,directory}){
    if(!await script('!!window.VideoEncoder&&!!window.AudioEncoder'))return
    await evaluate("await api.upload([("+pulses.toString()+")()],'assets');"+
        "const t=app.tab; const g=structuredClone(t.sequence.data);g.speech=[[3.8125,'click.wav',0,.5]];"+
        "(await import('./editor.js')).replace(t,JSON.stringify(g))")
    await until('app.tab.sequence?.data?.speech?.length===1')
    async function begin(preset){
        await click('#cut-export')
        await until('!!document.querySelector("dialog.cut-panel[open] [data-answer=browser]")')
        if(preset.start===undefined){
            assert.equal(await script('document.querySelector("[name=film-width]").value'),'320')
            assert.equal(await script('document.querySelector("[name=film-end]").value'),preset.format==='mp4'?'4.25':'4')
        }
        const settings={width:320,backend:'cpu',format:'webm',start:3.75,end:4.25,...preset}
        await evaluate('for(const [name,value] of Object.entries('+JSON.stringify(settings)+')){'+
            'const field=document.getElementsByName("film-"+name)[0];field.value=value;'+
            'field.dispatchEvent(new Event("change",{bubbles:true}))}')
        await until('document.querySelector("[data-answer=browser]:enabled")')
        await click('[data-answer=browser]')
    }
    async function save(ext){
        await until('!!document.querySelector(".film-result[open] video")?.videoWidth')
        assert.equal(await script('document.querySelector(".film-result video").videoWidth'),320)
        await click('#film-download')
        const movie=join(directory,'Rehearsal.'+ext)
        for(let i=0;i<150&&!existsSync(movie);i++)await wait(100)
        const bytes=readFileSync(movie)
        assert(bytes.length>1000)
        if(ext==='webm')assert(bytes.includes('A_OPUS')&&bytes.includes('V_VP'))
        else assert(bytes.includes('ftyp')&&bytes.includes('avc1')&&!bytes.includes('mp4a'))
        await click('#modal .modal-header button')
        await until('!document.querySelector("dialog[open]")')
    }
    await begin({start:0,end:4})
    await until('document.querySelector(".film-busy[open] progress")?.value>=1')
    await click('#modal [data-answer=cancel]')
    await until('!document.querySelector("dialog[open]")')
    await begin({})
    await save('webm')
    const supported=codec=>evaluate("const m=await import('./mux.js');return m.canEncodeVideo('"+codec+
        "',{width:320,height:180,bitrate:1500000})")
    if(await supported('avc')){
        if(!await evaluate("const m=await import('./mux.js');return m.canEncodeAudio('aac',"+
            "{numberOfChannels:2,sampleRate:48000,bitrate:128000})")){
            await click('#cut-export')
            await until('!!document.querySelector("dialog.cut-panel[open] [data-answer=browser]")')
            await evaluate('const f=document.getElementsByName("film-format")[0];f.value="mp4";'+
                'f.dispatchEvent(new Event("change",{bubbles:true}))')
            await until('!!document.querySelector(".cut-unsupported")')
            assert(await script('document.querySelector("[data-answer=browser]").disabled'))
            assert(!await script('document.querySelector("[data-answer=copy]").disabled'))
            await click('#modal .modal-header button')
            await until('!document.querySelector("dialog[open]")')
        }
        await begin({format:'mp4',audio:'no'})
        await save('mp4')
    }
    await evaluate("await app.tab.sequence.seek(1)")
    assert.equal(await script("document.querySelector('.cut-player').dataset.ready"),'1')
}
