import {tr,el,btn,span,icon,input,clamp,act} from './core.js'
import {duration} from './fx-data.js'
import {canKey,keyAt,addKey,deleteKey} from './fx-keys.js'
import {tracks} from './fx-tracks.js'

export function clock(v){
    const box=el('div','fx-clock')
    const line=el('div','fx-ruler row')
    const strips=tracks(v)
    let playing=false,id=0,prev=0,shown
    const start=btn('RotateCcw',tr('返回粒子起点','Restart particles'),()=>seek(0))
    const play=btn('Play',tr('播放粒子','Play particles'),()=>{
        if(playing)return pause()
        if(v.time>=duration(v.data))v.time=0
        v.clearImage()
        prev=0;playing=true
        display()
        id=requestAnimationFrame(frame)
    })
    const pos=input(tr('粒子时间（秒）','Particle time (s)'),'','number')
    pos.step=.01;pos.min=0;pos.className='fx-time mono'
    const rail=input(tr('特效时间线','Effects timeline'),'','range')
    rail.min=0;rail.step='any';rail.className='fill'
    const length=span('','muted mono small')
    const key=btn('Diamond',tr('添加发射关键帧','Add emitter keyframe'),()=>v.change(e=>{addKey(e,v.time)}))
    const remove=btn('Trash2',tr('移除发射关键帧','Remove emitter keyframe'),()=>v.change(e=>{deleteKey(e,v.time)}))
    line.append(start,play,pos,rail,length,key,remove)
    box.append(line,strips.box)
    pos.onchange=()=>seek(Number.isFinite(pos.valueAsNumber)?pos.valueAsNumber:v.time)
    rail.oninput=()=>seek(+rail.value,true)
    rail.onchange=()=>seek(+rail.value)
    function display(force=false){
        if(!v.data)return
        const max=duration(v.data)
        if(shown!==playing){
            play.replaceChildren(icon(playing?'Pause':'Play',14))
            play.setAttribute('aria-pressed',playing)
            play.title=playing?tr('暂停粒子','Pause particles'):tr('播放粒子','Play particles')
            play.setAttribute('aria-label',play.title)
            shown=playing
        }
        pos.max=rail.max=max
        length.textContent=+max.toFixed(3)+' s'
        pos.value=+v.time.toFixed(5);rail.value=v.time
        const e=v.data.emitters[v.selected]
        const present=keyAt(e,v.time)>=0
        key.disabled=playing||!v.tab.editable||!canKey(e,v.data,v.time)
        key.setAttribute('aria-pressed',present)
        remove.disabled=playing||!v.tab.editable||!present
        strips.display(force)
    }
    function step(now){
        const dt=prev?Math.min(.15,(now-prev)*.001):0
        prev=now
        v.time+=dt
        const end=duration(v.data)
        if(v.time>=end){
            if(v.data.loop===false){v.time=end;pause();v.draw();return}
            v.time%=end
        }
        display()
        v.draw(false)
    }
    function frame(now){
        if(!playing||!v.current())return
        if(!document.hidden)step(now)
        else prev=0
        if(playing)id=requestAnimationFrame(frame)
    }
    function pause(inspect=true){
        if(!playing)return
        cancelAnimationFrame(id)
        playing=false
        display(true)
        if(inspect&&v.current())act.inspect()
    }
    function seek(t,fast=false){
        pause(false)
        v.clearImage()
        v.time=clamp(t,0,duration(v.data))
        display(!fast)
        v.draw()
        if(!fast)act.inspect()
    }
    return {box,display,seek,pause,get playing(){return playing},close(){
        cancelAnimationFrame(id);playing=false;strips.close()
    }}
}
