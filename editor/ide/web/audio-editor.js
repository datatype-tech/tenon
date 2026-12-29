import {act,file,el,span,btn,input,guard,icon,base,stem,dir,blob,bytes,blank,toast} from './core.js'
import {panel} from './dialogs.js'
import {hz,db,clamp,mix,selection,trim,wave} from './audio-data.js'
import {readAudio,transport,saveClip} from './audio-io.js'
import {waveform} from './audio-wave.js'
import {addToFilm} from './timeline-sound.js'
import {recordAudio} from './audio-record.js'

const seconds=i=>(i/hz).toFixed(3)
function snippet(path){
    const relative=path.slice('assets/'.length)
    const voice='const audio=import("tenon.engine.audio.mixer");\n'+
        'const clip=mixer.load(assets+"/"+'+JSON.stringify(relative)+');\n'+
        'if (clip>=0) mixer.play(clip,audio.effects,false,1.0,1.0);'
    const body=el('div','stack a-example'),code=el('textarea')
    code.readOnly=true;code.value=voice;code.rows=5;code.spellcheck=false
    body.append(span('assets 是工程的资源目录，mixer 是已经打开的 Mixer。'),code,
        btn('Copy','复制示例',async()=>{code.select();await navigator.clipboard.writeText(voice);toast('已复制')},'复制','solid'))
    return panel('在 Bid 中播放',body,[],'a-record')
}
function editor(t,tracks,box){
    const total=tracks[0].length
    const cut=selection(tracks)
    const stamp=file(t.path)?.stamp
    if(t.audio?.stamp!==stamp||t.audio?.total!==total)t.audio={stamp,total,undo:[],redo:[]}
    const {undo,redo}=t.audio
    if(t.audio.cut)Object.assign(cut,t.audio.cut)
    t.audio.cut=cut
    let gesture
    const prev=btn('Undo2','撤销剪辑',()=>restore(undo,redo))
    const next=btn('Redo2','重做剪辑',()=>restore(redo,undo))
    function restore(from,to){
        if(!from.length)return
        to.push({...cut})
        update(from.pop(),null,true)
    }
    const head=el('div','a-head row'),bar=el('div','a-bar row'),fields=el('div','a-fields')
    const readout=span('','a-time'),peak=span('','a-peak'),duration=span('','a-duration')
    const info=el('div','a-status row'),tools=el('div','a-tools row')
    const play=btn('Play','试听选段',()=>player.play(),'试听','solid')
    play.id='audio-play'
    const stop=btn('Square','回到选段起点',()=>player.stop())
    const loop=btn('RefreshCcw','循环试听',()=>loop.setAttribute('aria-pressed',player.loop()))
    const mono=btn('AudioLines','合为单声道',()=>update({mono:!cut.mono}),'单声道','solid')
    const graph=waveform(tracks,cut,(start,end,group)=>update({start,end},group),seek)
    const player=transport(tracks,cut,i=>{
        graph.cursor(i);readout.textContent=seconds(i)+' s'
    },running=>{
        play.setAttribute('aria-pressed',running)
        play.replaceChildren(icon(running?'Pause':'Play',15),span(running?'暂停':'试听'))
    })
    const controls={}
    let timer
    function seek(i){
        player.stop(clamp(i,cut.start,cut.end))
    }
    function update(value,group,restoring=false){
        if(!restoring&&Object.keys(value).some(k=>value[k]!==cut[k])){
            if(!group||gesture!==group)undo.push({...cut})
            if(undo.length>50)undo.shift()
            redo.length=0
        }
        gesture=group
        prev.disabled=!undo.length;next.disabled=!redo.length
        Object.assign(cut,value)
        cut.start=clamp(cut.start,0,total-1)
        cut.end=clamp(cut.end,cut.start+1,total)
        const count=cut.end-cut.start
        for(const name of ['rise','fall'])cut[name]=clamp(cut[name],0,count)
        for(const [name,field] of Object.entries(controls)){
            const scale=name==='db'?1:name==='start'||name==='end'?hz:hz/1000
            field.value=+(cut[name]/scale).toFixed(6)
        }
        player.stop();graph.render()
        mono.setAttribute('aria-pressed',cut.mono)
        duration.textContent='选中 '+seconds(count)+' s · '+bytes(44+count*(cut.mono?1:tracks.length)*2)
        clearTimeout(timer)
        timer=setTimeout(()=>{
            const value=mix(tracks,cut,true).peak
            peak.classList.toggle('over',value>1)
            peak.textContent=(value>1?'削波 ':'峰值 ')+(value?db(value).toFixed(1):'−∞')+' dBFS'
        },85)
    }
    function param(key,title,unit,min,max,step,scale){
        const label=el('label','stack'),field=input(title,0,'number')
        field.id='audio-'+key
        Object.assign(field,{min,max,step})
        field.onchange=()=>{
            const value=field.valueAsNumber
            if(!Number.isFinite(value)){update({});return}
            let n=clamp(value,min,max)
            n=key==='db'?n:Math.round(n*scale)
            if(key==='start')n=Math.min(n,cut.end-1)
            update({[key]:n})
        }
        controls[key]=field
        label.append(span(title+' · '+unit),field)
        fields.append(label)
    }
    const reset=btn('RotateCcw','还原剪辑',()=>{update(selection(tracks));graph.fit()},'还原')
    const record=btn('Mic','录制新音频',()=>{player.stop();return recordAudio(dir(t.path))})
    const save=btn('Save','另存选段',()=>saveClip(t,tracks,cut),'另存 WAV','primary',15)
    const download=btn('Download','下载选段',()=>blob(wave(mix(tracks,cut).channels),stem(t.path)+'.wav','audio/wav'))
    const script=btn('Braces','在 Bid 中播放',()=>snippet(t.path))
    script.hidden=!/^assets\/.+\.(wav|ogg)$/i.test(t.path)
    const link=btn('Film','加入时间轴',()=>{player.stop();return addToFilm(t,link)})
    link.id='audio-cue';link.hidden=script.hidden
    script.id='audio-bid';save.id='audio-save'
    head.append(icon('AudioLines',17),span(base(t.path),'truncate bright'),span('','fill'),record,link,script,download,save)
    bar.append(play,stop,loop,readout,span('','fill'),btn('ZoomOut','缩小波形',()=>graph.zoom(2)),
        btn('ZoomIn','放大波形',()=>graph.zoom(.5)),btn('Focus','缩放到选段',graph.focus),btn('Scan','完整波形',graph.fit))
    const source=span('48 kHz · '+(tracks.length===2?'立体声':'单声道')+' · '+seconds(total)+' s','sub')
    info.append(source,span('','fill'),duration,peak)
    param('start','起点','s',0,(total-1)/hz,.001,hz);param('end','终点','s',1/hz,total/hz,.001,hz)
    param('rise','淡入','ms',0,total/hz*1000,1,hz/1000);param('fall','淡出','ms',0,total/hz*1000,1,hz/1000)
    param('db','增益','dB',-60,48,.5,1)
    const normalize=btn('Activity','归一到 -1 dBFS',()=>{
        const peak=mix(tracks,{...cut,db:0},true).peak
        if(!peak)throw Error('选段为静音')
        const value=Math.round((-1-db(peak))*100)/100
        if(value>48||value< -60)toast('增益超出范围，已限制')
        update({db:clamp(value,-60,48)})
    },'峰值归一','solid',14)
    normalize.id='audio-normalize'
    mono.id='audio-mono';mono.hidden=tracks.length===1
    const auto=btn('ArrowUpDown','裁去低于 -48 dBFS 的首尾',()=>update(trim(tracks,cut)),'去首尾静音','solid',14)
    auto.id='audio-trim'
    tools.append(auto,normalize,mono,span('','fill'),prev,next,reset)
    graph.canvas.addEventListener('keydown',e=>{
        if((e.ctrlKey||e.metaKey)&&e.code==='KeyZ'){
            e.preventDefault();e.stopPropagation()
            if(e.shiftKey)next.click()
            else prev.click()
        }
    })
    graph.canvas.onkeydown=guard(e=>{
        if(e.code==='Space')return player.play()
        if(e.key==='Escape')player.stop()
        if(['ArrowLeft','ArrowRight'].includes(e.key))seek(player.position()+(e.key==='ArrowLeft'?-1:1)*(e.shiftKey?1:480))
    })
    graph.canvas.addEventListener('keydown',e=>{
        if(['Space','ArrowLeft','ArrowRight'].includes(e.code))e.preventDefault()
    })
    const hint=span('拖动选择范围，单击定位。空格试听，按住 Shift 和方向键逐采样微调。','muted small')
    const body=el('div','a-body stack')
    body.append(bar,graph.box,info,fields,tools,hint)
    box.replaceChildren(head,body)
    update({})
    return ()=>{clearTimeout(timer);graph.destroy();player.dispose()}
}

export function showAudio(t,target,src){
    const box=el('div','audio-edit stack')
    const cancel=new AbortController(),tag=el('audio')
    let dispose
    target.append(box)
    box.append(blank('LoaderCircle','读取波形…'))
    const fallback=message=>{
        if(cancel.signal.aborted)return
        tag.controls=true
        const card=blank('AudioLines',base(t.path),message)
        card.append(tag)
        box.replaceChildren(card)
    }
    tag.onloadedmetadata=async()=>{
        t.seconds=tag.duration;t.duration=t.seconds.toFixed(2)+' s'
        act.drawInspector()
        try{
            const tracks=await readAudio(t,cancel.signal)
            if(tracks)dispose=editor(t,tracks,box)
        }catch(e){fallback(e.message)}
    }
    tag.onerror=()=>fallback('浏览器无法解码此音频')
    tag.preload='metadata';tag.src=src
    return ()=>{
        cancel.abort();tag.onloadedmetadata=tag.onerror=null
        tag.pause();tag.removeAttribute('src');tag.load();dispose?.()
    }
}
