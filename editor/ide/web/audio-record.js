import {$,act,btn,dir,el,file,input,span,icon} from './core.js'
import {panel} from './dialogs.js'
import {hz,db,wave} from './audio-data.js'
import {nextName,storeWave} from './audio-io.js'

async function resample(data,rate){
    if(rate===hz)return data
    const target=new OfflineAudioContext(1,Math.max(1,Math.round(data.length*hz/rate)),hz)
    const input=target.createBufferSource()
    input.buffer=new AudioBuffer({length:data.length,sampleRate:rate,numberOfChannels:1})
    input.buffer.copyToChannel(data,0)
    input.connect(target.destination);input.start()
    return (await target.startRendering()).getChannelData(0)
}

export async function recordAudio(folder){
    const body=el('div','a-take stack')
    const notice=el('p','muted','点「开始录音」后才会申请麦克风权限。最多 2 分钟，录音留在此页，点保存后才会写入当前工程。')
    const action=btn('Mic','开始录音',start,'开始录音','solid'),stop=btn('Square','停止录音',finish,'停止','solid')
    const row=el('div','row'),status=span('准备就绪','sub'),meter=el('meter')
    const clock=span('00.000','a-time'),audio=el('audio')
    const field=input('工程内录音路径',nextName(folder|| (file('assets')?'assets':''),'录音'))
    const foot=el('div','row'),save=btn('Save','保存录音',commit,'保存录音','primary')
    action.id='take-start';stop.id='take-stop';save.id='take-save';field.id='take-name'
    meter.min=0;meter.max=1;meter.value=0;meter.setAttribute('aria-label','输入峰值')
    status.setAttribute('role','status')
    row.append(clock,meter)
    audio.controls=true;audio.hidden=true
    body.append(notice,field,row,audio,status,foot)
    foot.append(action,stop,span('','fill'),save)
    save.disabled=stop.disabled=true
    let data,stream,ctx,work,handle,bucket,frames=0,version=0,disposed=false,source
    function clear(){
        source?.disconnect();work?.disconnect()
        if(work){work.port.onmessage=null;work.port.close()}
        stream?.getTracks().forEach(t=>t.stop())
        if(ctx&&ctx.state!=='closed')ctx.close().catch(()=>{})
        ctx=stream=work=source=null;meter.value=0
        stop.disabled=true
    }
    function forget(){
        audio.pause();audio.removeAttribute('src');audio.load()
        if(handle)URL.revokeObjectURL(handle)
        handle=data=null;audio.hidden=true;save.disabled=true
    }
    function fail(error){
        version++
        clear()
        status.textContent=error.name==='NotAllowedError'?'麦克风权限未授予，可在浏览器中允许或直接导入音频。':error.message
        action.disabled=false;save.disabled=!data
    }
    async function closeTake(rate,id){
        clear()
        if(!frames)return fail(Error('没有收到采样，请检查录音设备'))
        const take=new Float32Array(frames)
        let p=0
        for(const packet of bucket){take.set(packet,p);p+=packet.length}
        bucket=[]
        const mono=await resample(take,rate)
        if(id!==version)return
        data=[mono]
        handle=URL.createObjectURL(new Blob([wave(data)],{type:'audio/wav'}))
        audio.src=handle;audio.hidden=false
        action.disabled=save.disabled=false
        action.replaceChildren(icon('Mic'),span('重新录制'))
        action.setAttribute('aria-label','重新录制')
        status.textContent='可先试听。重新录制将放弃本次录音。'
    }
    async function start(){
        if(action.disabled||disposed)return
        if(!navigator.mediaDevices?.getUserMedia||!window.AudioWorkletNode)
            return fail(Error('需在 HTTPS 或本机使用支持麦克风和 AudioWorklet 的浏览器'))
        const id=++version
        action.disabled=save.disabled=true;status.textContent='等待麦克风授权…'
        audio.pause()
        try{
            ctx=new AudioContext()
            await ctx.resume()
            if(id!==version)return
            await ctx.audioWorklet.addModule(new URL('./audio-take.js',import.meta.url))
            if(id!==version)return
            const device=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1}})
            if(id!==version){device.getTracks().forEach(t=>t.stop());return}
            stream=device
            source=ctx.createMediaStreamSource(stream)
            work=new AudioWorkletNode(ctx,'tenon-capture',{channelCount:1,channelCountMode:'explicit'})
            const rate=ctx.sampleRate
            work.port.onmessage=({data:{data:packet,done}})=>{
                if(id!==version)return
                let peak=0
                for(const v of packet)peak=Math.max(peak,Math.abs(v))
                frames+=packet.length
                if(packet.length)bucket.push(packet)
                clock.textContent=(frames/rate).toFixed(3).padStart(6,'0')
                status.textContent='正在录制 · '+(peak?db(peak).toFixed(1)+' dBFS':'静音')
                meter.value=Math.max(0,1+db(peak)/72)
                if(done)closeTake(rate,id).catch(fail)
            }
            work.onprocessorerror=()=>{if(id===version)fail(Error('录音中断，请检查设备'))}
            stream.getAudioTracks()[0].onended=finish
            forget()
            frames=0;bucket=[];clock.textContent='00.000'
            status.textContent='正在录制…'
            source.connect(work);work.connect(ctx.destination)
            stop.disabled=false
        }catch(e){if(id===version)fail(e)}
    }
    function finish(){
        if(work&&!stop.disabled){
            stop.disabled=true
            work.port.postMessage('finish')
        }
    }
    async function commit(){
        if(save.disabled||!data||disposed)return
        const path=field.value
        action.disabled=save.disabled=true
        try{
            await storeWave(path,data)
            if(disposed)return
            $('modal').close('saved')
            act.folder(dir(path));await act.open(path)
        }catch(e){fail(e)}
    }
    const close=()=>{disposed=true;version++;clear();forget()}
    window.addEventListener('pagehide',close)
    try{await panel('录制音频',body,[],'a-record')}
    finally{window.removeEventListener('pagehide',close);close()}
}
