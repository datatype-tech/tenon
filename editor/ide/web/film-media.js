// Encode at film time. A slow ray-traced frame must never make the movie longer.
import {dir,clamp} from './core.js'
import {get} from './store.js'
import {fade} from './timeline-preview.js'
import {stage} from './stage.js'
import {Output,BufferTarget,CanvasSource,AudioBufferSource,Mp4OutputFormat,WebMOutputFormat,
    canEncodeVideo,canEncodeAudio} from './mux.js'

const hz=48000
const hasSpeech=(p,g)=>p.audio&&g.speech?.length
export const bitrate=p=>clamp(Math.ceil(p.width**2*9/16*p.fps*.25),1500000,65000000)
export function unavailable(p){
    if(!globalThis.VideoEncoder||!globalThis.VideoFrame)return '当前浏览器无法使用 WebCodecs'
    if(p.shutter)return '非零快门角度需要本机 SDK'
    if(p.backend==='cpu'&&p.quality==='photo')return '网页路径追踪需要选择自动后端并启用 WebGPU'
    if((bitrate(p)+160000)*p.frames/p.fps/8>200*1024**2)return '预计超过 200 MiB，请缩短范围或用本机 SDK'
    return ''
}
function overlay(ctx,g,t,p,h){
    const w=p.width
    ctx.save()
    ctx.fillStyle='#01070c'
    if(g.bars!==false){
        const y=Math.round(h*17/270)
        ctx.fillRect(0,0,w,y);ctx.fillRect(0,h-y,w,y)
    }
    ctx.globalAlpha=1-fade(t,0,g.duration,g.fade||0)
    ctx.fillRect(0,0,w,h)
    const line=g.captions?.find(([a,b])=>t>=a&&t<b)
    if(line){
        const zh=p.language==='zh',font=(zh?11.8:10)*h/270
        const text=line[zh?3:2]
        ctx.globalAlpha=fade(t,line[0],line[1],Math.min(.18,(line[1]-line[0])*.28))
        ctx.font=`500 ${font}px system-ui, sans-serif`;ctx.textAlign='center';ctx.textBaseline='middle'
        ctx.fillStyle='#fff5dc';ctx.shadowColor='#000';ctx.shadowBlur=font*.18;ctx.shadowOffsetY=font*.09
        const lines=['']
        for(const ch of text){
            const tooWide=ctx.measureText(lines.at(-1)+ch).width>w*.84
            if(tooWide||ch==='\n')lines.push('')
            if(ch!=='\n')lines[lines.length-1]+=ch
        }
        lines.reverse().forEach((line,i)=>ctx.fillText(line,w/2,h-(31+15*i)*h/270))
    }
    ctx.restore()
}
// Tenon speech cues do not overlap. Keep only the active cue decoded and
// deliver consecutive stereo blocks, including silence before and between cues.
function speech(p,cues,track){
    const decoder=new OfflineAudioContext(2,1,hz)
    const base=dir(p.timeline)+'/'
    const starts=cues.map(c=>Math.round((c[0]-p.start)*hz))
    let i=0,sample=0,clip
    while(i+1<cues.length&&starts[i+1]<=0)i++
    return async end=>{
        const out=new AudioBuffer({length:end-sample,sampleRate:hz,numberOfChannels:2})
        while(i<cues.length&&starts[i]<end){
            const [,path,,gain]=cues[i]
            if(!clip){
                const data=get(base+path)?.data
                if(!data)throw Error('找不到语音文件 · '+path)
                try{clip=await decoder.decodeAudioData(data.slice().buffer)}
                catch{throw Error('浏览器无法解码语音 · '+path)}
            }
            const from=Math.max(sample,starts[i]),stop=Math.min(end,starts[i]+clip.length,starts[i+1]??end)
            for(let ch=0;ch<2;ch++){
                const dst=out.getChannelData(ch),src=clip.getChannelData(Math.min(ch,clip.numberOfChannels-1))
                for(let k=from;k<stop;k++)dst[k-sample]=clamp(src[k-starts[i]]*gain,-1,1)
            }
            if(starts[i]+clip.length>end&&(starts[i+1]??Infinity)>end)break
            i++;clip=null
        }
        sample=end
        await track.add(out)
    }
}
export async function profile(p,g){
    const reason=unavailable(p)
    if(reason)throw Error(reason)
    const {width}=p,height=width*9/16,webm=p.format==='webm'
    if(p.quality==='photo'&&!navigator.gpu)throw Error('路径追踪需要启用 WebGPU 或使用本机 SDK')
    const useAudio=hasSpeech(p,g)
    const options={width,height,bitrate:bitrate(p)}
    const audioCodec=webm?'opus':'aac'
    let codec=webm?'vp9':'avc'
    if(!await canEncodeVideo(codec,options)){
        if(webm&&await canEncodeVideo('vp8',options))codec='vp8'
        else throw Error(webm?'浏览器不支持 VP9 或 VP8 编码，请降低分辨率或使用 SDK':'浏览器无法编码此尺寸的 H.264，请改用 WebM 或本机 SDK')
    }
    if(useAudio&&!await canEncodeAudio(audioCodec,{numberOfChannels:2,sampleRate:hz,bitrate:128000}))
        throw Error(webm?'浏览器不能编码 Opus，请使用本机 SDK':'浏览器不能编码 AAC。请选 WebM，或用本机 SDK 导出带语音的 MP4。')
    return {codec,options,webm,useAudio,audioCodec}
}
export async function encodeMovie(p,g,shot,signal,progress){
    const {codec,options,webm,useAudio,audioCodec}=await profile(p,g)
    const {width,frames,fps}=p,height=width*9/16
    signal.throwIfAborted()
    const canvas=new OffscreenCanvas(width,height)
    const ctx=canvas.getContext('2d',{alpha:false})
    const output=new Output({format:webm?new WebMOutputFormat():new Mp4OutputFormat({fastStart:'in-memory'}),
        target:new BufferTarget()})
    const video=new CanvasSource(canvas,{codec,bitrate:options.bitrate,keyFrameInterval:2})
    output.addVideoTrack(video,{frameRate:fps})
    let sound
    if(useAudio){
        const audio=new AudioBufferSource({codec:audioCodec,bitrate:128000})
        output.addAudioTrack(audio)
        sound=speech(p,g.speech,audio)
    }
    const photo=p.quality==='photo'?{spp:p.spp,bounces:p.bounces}:false
    const renderer=photo?'webgpu':p.backend==='cpu'?'wasm':'auto'
    const job={...shot,movie:true,width,renderer,photo}
    let backend,finished=false
    try{
        await output.start()
        for(let i=0;i<frames;i++){
            const time=p.start+i/fps
            signal.throwIfAborted()
            const {model,frame}=await stage({...job,time},signal)
            try{
                signal.throwIfAborted()
                backend=model.backend
                if(frame.width!==width||frame.height!==height)throw Error('光追帧尺寸不匹配，请降低分辨率')
                ctx.drawImage(frame,0,0)
                if(p.hud)overlay(ctx,g,time,p,height)
            }finally{frame.close()}
            await video.add(i/fps,1/fps)
            if(sound&&((i+1)%6===0||i===frames-1))await sound(Math.round((i+1)*hz/fps))
            progress(i+1,backend)
        }
        signal.throwIfAborted()
        await output.finalize()
        finished=true
        return {blob:new Blob([output.target.buffer],{type:'video/'+p.format}),codec,backend,audio:useAudio?audioCodec:''}
    }finally{
        if(!finished)await output.cancel().catch(()=>{})
    }
}
