import {tr,el,btn,input,span,icon,guard,clamp,debounce} from './core.js'
import {keyIndex,rounded,inputs} from './rig-data.js'
import {insertKey,setGoal} from './rig-key.js'

export function timeline(v){
    const box=el('div','rig-timeline stack')
    const line=el('div','row')
    const track=el('div','rig-rail fill')
    const scale=input(tr('动画时间','Animation time'),'','range'),marks=el('div','rig-marks')
    scale.min=0;scale.step='any';scale.id='rig-time'
    let playing=false,timer,shown,renderedKeys,marked=-1,range
    const play=btn('Play',tr('播放姿势','Play pose'),()=>{
        if(playing)return pause()
        playing=true
        display()
        timer=setInterval(guard(advance),66)
        return advance()
    })
    const home=btn('RotateCcw',tr('回到起点','Rewind'),()=>seek(0))
    const now=input(tr('时间（秒）','Time (s)'),'','number')
    now.step=.01;now.min=0;now.max=86400;now.className='rig-clock mono'
    const key=btn('Diamond',tr('添加关键帧','Add keyframe'),()=>{
        pause()
        const value=goal()
        v.edit(c=>{insertKey(c,value,v.time)})
    })
    const remove=btn('Trash2',tr('删除此关键帧','Delete keyframe'),()=>{
        pause()
        const value=goal()
        v.edit(c=>{
            const i=keyIndex(c,v.time)
            if(i<0)return
            if(c.keys.length<=1){delete c.keys;setGoal(c,value,v.time)}
            else{
                c.keys.splice(i,1)
                c.keys[0].time=0
            }
        })
    })
    const end=span('','mono small muted')
    const goal=()=>v.pose?.hints[v.selected]?.target||inputs(v.data.controls[v.selected])
    track.append(scale,marks)
    line.append(home,play,now,span('s','small muted'),track,end,key,remove)
    box.append(line)
    function duration(){
        const clip=v.model?.mesh?.clips.find(x=>x.name===v.clip)?.duration
        const keys=Math.max(0,...v.data.controls.map(c=>c.keys?.at(-1).time||0))
        return Math.max(.1,clip||0,keys,v.pose?.transfer||0)||1
    }
    function display(){
        const c=v.data.controls[v.selected]
        const i=c?keyIndex(c,v.time):-1
        if(shown!==playing){
            shown=playing
            play.replaceChildren(icon(playing?'Pause':'Play',14))
            play.setAttribute('aria-pressed',playing)
            play.title=playing?tr('暂停姿势','Pause pose'):tr('播放姿势','Play pose')
            play.setAttribute('aria-label',play.title)
        }
        const high=Math.max(v.time,duration(),c?.keys?.length>1?0:2)
        scale.max=high;scale.value=v.time
        now.value=+v.time.toFixed(4)
        end.textContent=high.toFixed(2)+' s'
        key.disabled=!c||!v.tab.editable||!v.valid||i>=0||c.keys?.length>=1024
        key.setAttribute('aria-pressed',i>=0)
        remove.disabled=!c||!v.tab.editable||i<0
        if(renderedKeys===c?.keys&&range===high){
            if(i!==marked){
                marks.children[marked]?.setAttribute('aria-pressed','false')
                marks.children[i]?.setAttribute('aria-pressed','true')
                marked=i
            }
            return
        }
        renderedKeys=c?.keys;range=high;marked=i
        marks.replaceChildren()
        for(const [k,frame] of (c?.keys||[]).entries()){
            const b=btn('Diamond',tr('前往 ','Go to ')+frame.time+' s',()=>seek(frame.time),'','',11)
            b.style.left=100*frame.time/high+'%'
            b.dataset.key=k
            b.setAttribute('aria-pressed',k===i)
            marks.append(b)
        }
    }
    const refresh=debounce(()=>v.preview.render(),60)
    function seek(t,fast=false){
        pause(false)
        v.time=rounded(clamp(t,0,86400))
        display()
        if(fast)refresh()
        else v.preview.render()
    }
    scale.oninput=()=>seek(+scale.value,true)
    scale.onchange=()=>seek(+scale.value)
    now.onchange=()=>{if(Number.isFinite(now.valueAsNumber))seek(now.valueAsNumber)}
    async function advance(){
        if(!playing||!v.current()||document.hidden||v.preview.busy)return
        const total=duration()
        const t=v.time+1/15
        v.time=t>=total?0:rounded(t)
        display()
        await v.preview.render(true)
    }
    function pause(redraw=true){
        refresh.cancel()
        if(!playing)return
        clearInterval(timer)
        playing=false
        display()
        if(redraw&&v.current())v.preview.render()
    }
    return {box,display,seek,pause,get active(){return playing},close(){clearInterval(timer);refresh.cancel();playing=false}}
}
