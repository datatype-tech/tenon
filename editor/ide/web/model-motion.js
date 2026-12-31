/** Generate a small ray-traced sequence while playing. The second loop can
 * reuse frames. Never queue more than one render or retain a full scene. */
import {tr,state as S,api,btn,el,icon,span,timeout,fail} from './core.js'

export function transport(tab,clip,render,present,caption) {
    const {shot}=tab
    const bar=el('div','model-motion row')
    const select=el('select'),time=el('input'),stamp=span('','small')
    const play=btn('Play',tr('播放动画','Play animation'),toggle)
    play.id='model-play'
    select.id='model-clip'
    select.setAttribute('aria-label',tr('动作片段','Animation clip'))
    time.id='model-time';time.type='range';time.min=0;time.step=.001
    time.setAttribute('aria-label',tr('动画时间','Animation time'))
    bar.append(play,select,time,stamp)
    clip.replaceChildren(bar)
    let epoch=0,running=false,sequence='',labels='',ready=true
    const frames=new Map()
    const label=()=>stamp.textContent=(+time.value).toFixed(2)+' / '+(+time.max).toFixed(2)+' s'
    function stop() {
        epoch++
        if(!running)return
        running=false
        play.title=tr('播放动画','Play animation');play.setAttribute('aria-label',play.title)
        play.replaceChildren(icon('Play'))
    }
    function sync(canPlay=true){
        ready=canPlay
        const {clips}=tab.mesh
        const options=JSON.stringify(clips)
        if(labels!==options){
            labels=options
            select.replaceChildren(new Option(tr('绑定姿势','Bind pose'),''),...clips.map(c=>new Option(c.name,c.name)))
        }
        const clip=clips.find(c=>c.name===shot.clip)
        select.value=clip?.name||''
        time.max=clip?.duration||0
        play.disabled=!canPlay||+time.max===0
        time.disabled=+time.max===0
        time.value=shot.time||0
        label()
    }
    select.onchange=()=>{shot.clip=select.value;shot.time=0;sync(false);render()}
    time.oninput=()=>{stop();label()}
    time.onchange=()=>{shot.time=+time.value;render()}
    function invalidate(){
        stop()
        frames.clear()
    }
    async function toggle(){
        if(running){render();return}
        const duration=+time.max
        if(!ready||!duration)return
        const key=JSON.stringify([shot.clip,shot.camera,shot.shape,S.settings.viewport])
        if(key!==sequence){invalidate();sequence=key}
        const id=++epoch
        running=true
        play.title=tr('暂停动画','Pause animation');play.setAttribute('aria-label',play.title)
        play.replaceChildren(icon('Pause'))
        const current=()=>epoch===id&&bar.isConnected&&tab===S.tab
        const length=Math.ceil(duration*12),step=duration/length
        let index=Math.floor(shot.time/step)%length
        try {
            while(current()){
                if(document.hidden){await timeout(240);continue}
                const start=performance.now()
                let frame=frames.get(index)
                if(!frame){
                    caption.textContent=tr('光追播放 · 正在渲染第 ','RT playback · Rendering frame ')+(index+1)+tr(' 帧',' frames')
                    const {image,blob}=await api('model',{path:tab.path,width:320,...shot,time:step*index})
                    if(!current())return
                    frame={image,blob}
                    frames.set(index,frame)
                    if(frames.size>144)frames.delete(frames.keys().next().value)
                }
                present(frame)
                time.value=shot.time=step*index
                label()
                caption.textContent=tr('光追播放 · ','RT playback · ')+(index+1)+' / '+length+tr(' 帧',' frames')
                index=(index+1)%length
                await timeout(Math.max(1,step*1000-(performance.now()-start)))
            }
        } catch(error) {
            if(current()){stop();caption.textContent=tr('播放中止','Playback stopped');fail(error)}
        }
    }
    return {stop,sync,invalidate}
}
