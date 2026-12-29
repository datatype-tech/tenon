import {act,state as S,dir,base,btn,toast,file,clamp,source,tabFor} from './core.js'
import {createLane} from './timeline-keys.js'
import {isTimeline} from './timeline-files.js'
import {menu} from './dialogs.js'
import {hz} from './audio-data.js'
import {readAudio} from './audio-io.js'

export function cue(view,path){
    const head=dir(view.tab.path)+'/'
    if(!view.data||!file(path))throw Error('请先检查时间轴和音频文件')
    if(!path.startsWith(head)||!/\.(wav|ogg)$/i.test(path))throw Error('请选用时间轴同目录或子目录中的 WAV、OGG 文件')
    if(view.time>=view.data.duration)throw Error('请把播放头放在影片结束前')
    if(view.data.speech?.some(r=>Math.abs(r[0]-view.time)<1/hz))throw Error('当前时刻已有语音，请移动播放头或编辑原来的关键帧')
    view.apply(g=>createLane(g,'speech',view.time,{sound:path.slice(head.length)}))
    view.inspect(true)
}
export function addToFilm(t,button){
    const films=[...S.files.values()].filter(f=>f.editable&&t.path.startsWith(dir(f.path)+'/')&&
        isTimeline(f.path,source(f.path)))
    if(!films.length)throw Error('请先在此目录或上级目录新建过场时间轴')
    menu(button,['将原音频插入播放头',...films.map(({path})=>{
        const at=tabFor(path)?.cutTime??0
        return ['Film',path+'  ·  '+at.toFixed(3)+' s',async()=>{
            const tab=await act.open(path,'visual')
            if(!tab.sequence?.data)throw Error('请检查时间轴格式')
            if(tab.sequence.time!==at)await tab.sequence.seek(at)
            if(S.tab===tab&&tab.sequence)cue(tab.sequence,t.path)
        }]
    })])
}

// Keep the audio clock steady when a traced frame takes longer than a film frame.
// Each cue stops at the following cue. Only the current and next source are staged.
export function soundtrack(view){
    let task,muted=false
    const toggle=btn('Volume2','语音预览',()=>{
        muted=!muted
        if(task)task.bus.gain.value=muted?0:1
        refresh()
    },'','tiny',15)
    toggle.id='cut-sound'
    function refresh(){
        toggle.hidden=!view.data?.speech?.length
        toggle.setAttribute('aria-pressed',!muted)
        toggle.title=muted?'语音已静音，点击开启':'语音已开启，点击静音'
    }
    function stop(){
        if(!task)return
        const old=task
        task=null
        clearTimeout(old.timer)
        old.cancel.abort()
        old.ctx.close().catch(()=>{})
    }
    async function prepare(){
        stop()
        const rows=view.data.speech
        if(!rows?.length)return
        const duration=view.data.duration
        const ctx=new AudioContext(),bus=ctx.createGain()
        const job=task={ctx,bus,cancel:new AbortController()}
        const here=dir(view.tab.path)+'/'
        bus.gain.value=muted?0:1;bus.connect(ctx.destination)
        const first=view.time
        let index=0,origin
        while(index+1<rows.length&&rows[index+1][0]<=first)index++
        async function load(){
            const path=here+rows[index][1]
            try{
                const item=file(path)
                if(!item||item.kind!=='audio')throw Error('找不到音频文件')
                const tracks=await readAudio(item,job.cancel.signal)
                if(task!==job||!tracks)return
                const data=ctx.createBuffer(tracks.length,tracks[0].length,hz)
                tracks.forEach((t,i)=>data.copyToChannel(t,i))
                return data
            }catch(e){if(task===job)toast(base(path)+' · '+e.message,'error')}
        }
        const clock=()=>Math.min(duration,ctx.currentTime-origin)
        function schedule(data){
            if(task!==job)return
            const [t,,,level]=rows[index]
            const next=rows[index+1]?.[0]??duration
            const now=Math.max(t,clock())
            if(data&&now<next&&now-t<data.duration){
                const voice=ctx.createBufferSource(),volume=ctx.createGain()
                voice.buffer=data;volume.gain.value=clamp(level,0,4)
                voice.connect(volume);volume.connect(bus)
                voice.onended=()=>{voice.disconnect();volume.disconnect()}
                voice.start(origin+now,now-t,Math.min(data.duration-(now-t),next-now))
            }
            index++
            if(index<rows.length)job.timer=setTimeout(()=>load().then(schedule),
                Math.max(0,(Math.max(now,next-1)-clock())*1000))
        }
        const [,buffer]=await Promise.all([ctx.resume(),load()])
        if(task!==job)return
        return ()=>{
            origin=ctx.currentTime-first
            schedule(buffer)
            return clock
        }
    }
    return {toggle,refresh,prepare,stop}
}
