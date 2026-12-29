import {act,api,base,dir,stem,file,demo,query,toast,url,join} from './core.js'
import {ask} from './dialogs.js'
import {hz,limit,mix,selection,wave} from './audio-data.js'

function duration(t,signal){
    if(t.seconds>0)return t.seconds
    return new Promise(resolve=>{
        const probe=new Audio()
        const end=()=>{
            const result=probe.duration
            probe.onloadedmetadata=probe.onerror=null
            signal.removeEventListener('abort',end)
            probe.removeAttribute('src');probe.load()
            resolve(result)
        }
        probe.onloadedmetadata=probe.onerror=end
        signal.addEventListener('abort',end,{once:true})
        probe.preload='metadata'
        probe.src=url('media',t.path)
    })
}
export async function readAudio(t,signal){
    if(signal.aborted)return
    const length=await duration(t,signal)
    if(signal.aborted)return
    if(!(length>0))throw Error('无法确定音频时长')
    if(t.size>64*1024*1024||length>limit/hz)throw Error('长音频使用流式试听。剪辑支持 5 分钟、64 MiB 以内的文件。')
    let bytes
    if(demo){
        const {get}=await import('./store.js')
        bytes=get(t.path).data.slice().buffer
    }else{
        const response=await fetch(url('media',t.path),{signal})
        if(!response.ok)throw Error('读取音频失败')
        bytes=await response.arrayBuffer()
    }
    if(signal.aborted)return
    const decoder=new OfflineAudioContext(2,1,hz)
    const clip=await decoder.decodeAudioData(bytes)
    if(signal.aborted)return
    if(clip.numberOfChannels>2||clip.length>limit)throw Error('剪辑支持 5 分钟内的单声道或立体声')
    const tracks=Array.from({length:clip.numberOfChannels},(_,i)=>clip.getChannelData(i))
    selection(tracks)
    return tracks
}
export function nextName(folder,name){
    const head=join(folder,name)
    let i=2,path=head+'.wav'
    while(file(path))path=head+' '+(i++)+'.wav'
    return path
}
export async function storeWave(path,tracks){
    if(!path.toLowerCase().endsWith('.wav')||base(path).length<5)throw Error('请输入 .wav 文件名')
    if(file(path))throw Error('同名文件已存在，请换一个文件名')
    if(demo&&44+tracks.length*tracks[0].length*2>32*1024*1024)
        throw Error('浏览器工程单个文件最多 32 MiB，请缩短选段、合并声道或改用下载')
    const bytes=wave(tracks)
    const data=new File([bytes],base(path),{type:'audio/wav'})
    await api(query('upload',path),data)
    await act.refresh()
    toast('已保存 '+path)
}
export async function saveClip(t,tracks,cut){
    const home=dir(t.path),suggestion=nextName(home,stem(t.path)+' 剪辑')
    const path=await ask('另存选段',suggestion,'48 kHz · 16 位 PCM WAV，保留原始资源。','另存',
        [home?home.length+1:0,suggestion.length-4])
    if(!path)return
    await storeWave(path,mix(tracks,cut).channels)
    act.folder(dir(path))
    await act.open(path)
}
export function transport(tracks,cut,draw,notify){
    let ctx,node,tick,since,offset,running=false,time=0,repeat=false,version=0
    const cursor=()=>running?offset+Math.round((ctx.currentTime-since)*hz):time
    function position(){
        const value=cursor()
        return value>=cut.end&&repeat?cut.start+(value-cut.start)%(cut.end-cut.start):Math.min(cut.end,value)
    }
    function update(){
        if(!running)return
        draw(position());tick=requestAnimationFrame(update)
    }
    function stop(at=cut.start){
        version++;cancelAnimationFrame(tick)
        if(node){
            node.onended=null;node.stop();node.disconnect();node=null
        }
        running=false;time=at
        notify(false);draw(at)
    }
    async function play(){
        if(running)return stop(position())
        const id=++version
        ctx??=new AudioContext()
        await ctx.resume()
        if(id!==version)return
        const {length,channels}=mix(tracks,cut)
        const buffer=ctx.createBuffer(channels.length,length,hz)
        channels.forEach((data,i)=>buffer.copyToChannel(data,i))
        node=ctx.createBufferSource()
        node.buffer=buffer;node.loop=repeat
        node.connect(ctx.destination)
        node.onended=()=>{if(id===version)stop()}
        since=ctx.currentTime;offset=time>=cut.end?cut.start:Math.max(time,cut.start)
        running=true
        node.start(since,(offset-cut.start)/hz)
        notify(true);update()
    }
    return {play,stop,position,
        loop:()=>{repeat=!repeat;if(node)node.loop=repeat;return repeat},
        dispose(){stop();if(ctx&&ctx.state!=='closed')ctx.close().catch(()=>{})}}
}
