import {tr,act,state as S,dir,base,btn,toast,file,source,tabFor} from './core.js'
import {keyNames} from './processor-types.js'
import {score,volume,automate} from './film-mix.js'
import {hasAudio} from './timeline-format.js'
import {createLane} from './timeline-keys.js'
import {isTimeline} from './timeline-files.js'
import {menu} from './dialogs.js'
import {hz} from './audio-data.js'
import {readAudio} from './audio-io.js'

export function cue(view,path){
    const head=dir(view.tab.path)+'/'
    if(!view.data||!file(path))throw Error(tr('请先检查时间轴和音频文件','Check timeline and audio files first'))
    if(!path.startsWith(head)||!/\.(wav|ogg)$/i.test(path))throw Error(tr('请选用时间轴同目录或子目录中的 WAV、OGG 文件','Choose WAV or OGG files beside the timeline or in a subfolder'))
    if(view.time>=view.data.duration)throw Error(tr('请把播放头放在影片结束前','Move the playhead before the end of the movie'))
    if(view.data.speech?.some(r=>Math.abs(r[0]-view.time)<1/hz))throw Error(tr('当前时刻已有语音，请移动播放头或编辑原来的关键帧','Speech already exists here. Move the playhead or edit the keyframe.'))
    view.apply(g=>createLane(g,'speech',view.time,{sound:path.slice(head.length)}))
    view.inspect(true)
}
export function addToFilm(t,button){
    const films=[...S.files.values()].filter(f=>f.editable&&t.path.startsWith(dir(f.path)+'/')&&
        isTimeline(f.path,source(f.path)))
    if(!films.length)throw Error(tr('请先在此目录或上级目录新建过场时间轴','Create a timeline in this folder or a parent first'))
    menu(button,[tr('将原音频插入播放头','Insert original audio at playhead'),...films.map(({path})=>{
        const at=tabFor(path)?.cutTime??0
        return ['Film',path+'  ·  '+at.toFixed(3)+' s',async()=>{
            const tab=await act.open(path,'visual')
            if(!tab.sequence?.data)throw Error(tr('请检查时间轴格式','Check timeline format'))
            if(tab.sequence.time!==at)await tab.sequence.seek(at)
            if(S.tab===tab&&tab.sequence)cue(tab.sequence,t.path)
        }]
    })])
}

/** Each lane stages its own next cue. They all start on the same audio clock. */
function player(job,track,first,here){
    const {ctx,cancel,master}=job
    const {cues,curve}=track
    const bus=job.inputs.get(track.bus)
    if(track.rows)bus.connect(job.insert(track.rows,false,track.bus)).connect(master)
    else bus.connect(master)
    let index=cues.findIndex(c=>c.end>first)
    let timer
    async function load(){
        if(index<0||index>=cues.length)return
        const path=here+cues[index].path
        try{
            const item=file(path)
            if(!item||item.kind!=='audio')throw Error(tr('找不到音频文件','Audio file missing'))
            const tracks=await readAudio(item,cancel.signal)
            if(cancel.signal.aborted||!tracks)return
            const data=ctx.createBuffer(tracks.length,tracks[0].length,hz)
            tracks.forEach((t,i)=>data.copyToChannel(t,i))
            return data
        }catch(e){if(!cancel.signal.aborted)toast(base(path)+' · '+e.message,'error')}
    }
    function start(data,origin){
        if(cancel.signal.aborted||index<0||index>=cues.length)return
        const c=cues[index++]
        const t=Math.max(c.start,first,ctx.currentTime-origin)
        if(data&&c.trim>=data.duration)toast(tr('源偏移超出音频时长 · ','Source offset exceeds duration · ')+c.path,'error')
        else if(data&&t<c.end){
            const offset=t-c.start+c.trim
            const length=c.loop?c.end-t:Math.min(data.duration-offset,c.end-t)
            if(length>0){
                const voice=ctx.createBufferSource(),gain=ctx.createGain()
                const start=Math.max(0,origin+t)
                voice.buffer=data
                voice.loop=c.loop
                voice.connect(gain)
                gain.connect(bus)
                gain.gain.setValueAtTime(volume(c,t),start)
                if(t<c.start+c.rise)gain.gain.linearRampToValueAtTime(c.level,origin+c.start+c.rise)
                if(c.fall>0){
                    if(t<c.end-c.fall)gain.gain.setValueAtTime(c.level,origin+c.end-c.fall)
                    gain.gain.linearRampToValueAtTime(0,origin+c.end)
                }
                voice.onended=()=>{voice.disconnect();gain.disconnect()}
                voice.start(start,offset%data.duration,length)
            }
        }
        if(index<cues.length)timer=setTimeout(()=>load().then(next=>start(next,origin)),
            Math.max(0,(origin+cues[index].start-1-ctx.currentTime)*1000))
    }
    return {load,play:(data,origin)=>{
        automate(bus.gain,curve,origin,first)
        start(data,origin)
    },stop:()=>clearTimeout(timer)}
}

/** The master mute switch is separate from automation and never alters the document. */
export function soundtrack(view){
    let task,muted=false
    const toggle=btn('Volume2',tr('音轨预览','Audio preview'),()=>{
        muted=!muted
        if(task)task.bus.gain.value=muted?0:1
        refresh()
    },'','tiny',15)
    toggle.id='cut-sound'
    function refresh(){
        toggle.hidden=!hasAudio(view.data)
        toggle.setAttribute('aria-pressed',!muted)
        toggle.title=muted?tr('音轨已静音，点击开启','Muted · Click to listen'):tr('音轨已开启，点击静音','Playing · Click to mute')
    }
    function stop(){
        if(!task)return
        const old=task
        task=null
        old.cancel.abort()
        for(const lane of old.players)lane.stop()
        old.ctx.close().catch(()=>{})
    }
    async function prepare(){
        stop()
        if(!hasAudio(view.data))return
        const {duration}=view.data
        const music=score(view.data)
        const ctx=new AudioContext({sampleRate:hz}),bus=ctx.createGain(),master=ctx.createGain()
        const job=task={ctx,bus,master,cancel:new AbortController(),players:[]}
        job.inputs=new Map(music.tracks.map(track=>[track.bus,ctx.createGain()]))
        const here=dir(view.tab.path)+'/',first=view.time
        if(view.data.processors?.length||music.tracks.some(t=>t.rows)){
            try{
                if(!ctx.audioWorklet||ctx.sampleRate!==hz)throw Error(tr('需要 48 kHz AudioWorklet。请使用 HTTPS 或本机地址。','48 kHz AudioWorklet required. Use HTTPS or localhost.'))
                await ctx.audioWorklet.addModule(new URL('./processor-worklet.js',import.meta.url))
                if(task!==job)return
                job.insert=(rows,master,bus='master')=>{
                    const keys=keyNames(rows)
                    const node=new AudioWorkletNode(ctx,'tenon-master',{channelCount:2,channelCountMode:'explicit',
                        numberOfInputs:1+keys.length,outputChannelCount:[2],processorOptions:{rows,master,bus,keys}})
                    keys.forEach((key,i)=>job.inputs.get(key)?.connect(node,0,i+1))
                    node.onprocessorerror=()=>{
                        if(task===job){stop();toast(tr('音频处理器已停止','Audio processor stopped'))}
                    }
                    return node
                }
                if(view.data.processors?.length)master.connect(job.insert(view.data.processors,true)).connect(bus)
                else master.connect(bus)
            }catch(error){
                if(task!==job)return
                stop()
                throw error
            }
        }else master.connect(bus)
        bus.gain.value=muted?0:1
        bus.connect(ctx.destination)
        job.players=music.tracks.map(track=>player(job,track,first,here))
        const [,buffers]=await Promise.all([Promise.all([ctx.resume(),view.checkAudio()]),Promise.all(job.players.map(p=>p.load()))])
        if(task!==job)return
        return ()=>{
            if(task!==job)return
            const origin=ctx.currentTime-first
            automate(master.gain,music.master,origin,first)
            job.players.forEach((p,i)=>p.play(buffers[i],origin))
            return ()=>Math.min(duration,ctx.currentTime-origin)
        }
    }
    return {toggle,refresh,prepare,stop}
}
