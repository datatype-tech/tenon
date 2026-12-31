import {tr,btn,dir,el,file,span} from './core.js'
import {readAudio} from './audio-io.js'
import {mixInput,score,stemReader} from './film-mix.js'
import {keyNames} from './processor-types.js'
import {compileProcessors} from './processor-dsp.js'
import {hasAudio} from './timeline-format.js'

const hz=48000,db=n=>n>0?(20*Math.log10(n)).toFixed(1)+' dBFS':'−∞ dBFS'

function source(view,begin,count,signal){
    const folder=dir(view.tab.path)+'/'
    const decode=async path=>{
        const item=file(folder+path)
        if(item?.kind!=='audio')throw Error(tr('未找到 ','Missing ')+path)
        const data=await readAudio(item,signal)
        if(!data)throw Error(tr('读取已取消','Read canceled'))
        return {length:data[0].length,numberOfChannels:data.length,getChannelData:i=>data[i]}
    }
    if(view.bus==='master'){
        const mix=mixInput(view.data,begin,decode)
        let input
        return async()=>({samples:await (input??=mix(count))})
    }
    const {tracks}=score(view.data)
    const cache=new Map()
    return async rows=>{
        const keys=Object.create(null)
        for(const name of [view.bus,...keyNames(rows)]){
            const track=tracks.find(t=>t.bus===name)
            if(!track)continue
            if(!cache.has(name))cache.set(name,stemReader([track],begin,decode)(0,count))
            keys[name]=(await cache.get(name))[name]
        }
        return {samples:keys[view.bus],keys}
    }
}

/** Show the min and max in each column so a narrow transient cannot disappear. */
function scope(canvas,input,output,begin){
    const ctx=canvas.getContext('2d'),w=canvas.width,h=canvas.height,n=input[0].length
    ctx.clearRect(0,0,w,h)
    ctx.font='19px monospace'
    ctx.fillStyle='#878d9a'
    ctx.lineWidth=1
    for(let i=0;i<=8;i++){
        const x=48+(w-76)*i/8
        ctx.fillRect(x,30,1,h-63)
        if(i%2===0)ctx.fillText((begin+i*n/(hz*8)).toFixed(2),x-24,h-8)
    }
    const peak=[]
    for(const [k,name] of ['L','R'].entries()){
        const mid=32+(k+.5)*(h-72)/2
        ctx.fillStyle='#9ca4b2'
        ctx.fillText(name,17,mid+6)
        ctx.fillRect(48,mid,w-76,1)
        let max=0
        for(const [data,color] of [[input,'#95a3c687'],[output,'#7ae4bbd9']]){
            const q=data[k]
            ctx.fillStyle=color
            for(let x=0;x<w-76;x++){
                let hi=0,lo=0
                const stop=Math.floor((x+1)*n/(w-76))
                for(let i=Math.floor(x*n/(w-76));i<stop;i++){
                    hi=Math.max(hi,q[i])
                    lo=Math.min(lo,q[i])
                }
                if(data===output)max=Math.max(max,hi,-lo)
                const height=(h-80)*.245
                ctx.fillRect(48+x,mid-Math.min(hi,1)*height,1,(Math.min(1,hi)-Math.max(-1,lo))*height)
            }
        }
        peak.push(max)
    }
    return peak
}

/** Decode four seconds from the playhead once. Never monitor, modify, or publish the source file. */
export function monitor(view,name,master){
    const root=el('section','processor-monitor'),canvas=el('canvas')
    canvas.width=1120
    canvas.height=364
    canvas.setAttribute('aria-label',name+tr('波形',' waveform'))
    const start=view.time<view.data.duration?view.time:0
    const count=Math.max(1,Math.round(hz*Math.min(4,view.data.duration-start)))
    const title=span(name,'fill'),levels=span('48 kHz','processor-level')
    const head=el('div','row'),bar=el('div','row'),state=span(tr('正在读取片段','Loading clips'),'muted')
    const abort=new AbortController()
    let input,output,voice,ctx,current,serial=0,timer
    function stop(){
        serial++
        if(voice){voice.onended=null;voice.stop();voice.disconnect();voice=null}
        for(const b of [dry,wet])b.setAttribute('aria-pressed','false')
        current=null
    }
    async function listen(button){
        const active=current===button
        stop()
        if(active||!output)return
        const turn=serial
        current=button
        button.setAttribute('aria-pressed','true')
        try{
            ctx??=new AudioContext({sampleRate:hz})
            await ctx.resume()
            if(turn!==serial)return
            const buffer=ctx.createBuffer(2,count,hz)
            const q=button===dry?input:output
            for(let k=0;k<2;k++){
                const a=buffer.getChannelData(k)
                for(let i=0;i<count;i++)a[i]=Math.min(1,Math.max(-1,q[k][i]))
            }
            voice=ctx.createBufferSource()
            voice.buffer=buffer
            voice.connect(ctx.destination)
            voice.onended=()=>{if(turn===serial)stop()}
            voice.start()
        }catch(error){if(turn===serial){stop();state.textContent=error.message}}
    }
    const dry=btn('Play',tr('试听原声','Listen dry'),()=>listen(dry),tr('原声','Dry'),'solid',13)
    const wet=btn('Play',tr('试听处理结果','Preview effects'),()=>listen(wet),tr('处理后','Processed'),'solid',13)
    head.append(title,levels)
    bar.append(dry,wet,span('','fill'),state)
    root.append(head,canvas,bar)
    dry.disabled=wet.disabled=true
    const pull=source(view,start,count,abort.signal)
    async function draw(rows,turn){
        const {samples,keys}=await pull(rows)
        if(turn!==serial||abort.signal.aborted)return
        if(!samples){
            state.textContent=tr('添加音频片段后可试听','Add an audio clip to listen')
            return
        }
        input=samples
        output=[new Float32Array(count),new Float32Array(count)]
        compileProcessors(rows,master,view.bus)(...input,...output,keys)
        const [l,r]=scope(canvas,input,output,start)
        levels.textContent='L '+db(l)+'    R '+db(r)
        levels.classList.toggle('hot',Math.max(l,r)>=1)
        dry.disabled=wet.disabled=false
        state.textContent='48 kHz  /  '+(count/hz).toFixed(2)+' s'
    }
    if(!hasAudio(view.data))state.textContent=tr('添加音频片段后可试听','Add an audio clip to listen')
    return {root,update(next){
        stop()
        const turn=serial
        clearTimeout(timer)
        dry.disabled=wet.disabled=true
        if(!next){
            levels.textContent=tr('等待有效参数','Waiting for valid parameters')
            canvas.getContext('2d').clearRect(0,0,canvas.width,canvas.height)
        }else if(hasAudio(view.data))timer=setTimeout(()=>draw(next,turn).catch(error=>{
            if(turn===serial&&!abort.signal.aborted)state.textContent=error.message
        }),input?72:0)
    },close(){
        abort.abort()
        clearTimeout(timer)
        stop()
        ctx?.close().catch(()=>{})
    }}
}
