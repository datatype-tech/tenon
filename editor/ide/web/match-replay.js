/** Only test inputs live here. The transport never writes a pose or test sequence into the asset. */
import {tr,el,span,btn,input,clamp,debounce,icon} from './core.js'
import {label} from './match-data.js'
import {compatible} from './sole-data.js'

const frames=60
export const intent=c=>({x:c?.velocity?.[0]??0,z:c?.velocity?.[1]??0,turn:c?.turn??0})
export function replay(v){
    const panel=el('div','match-replay')
    const targets=el('div','row match-inputs'),presets=el('div','row match-presets')
    const timeline=el('div','row match-timeline')
    const slider=input(tr('预览帧','Preview frame'),v.tick,'range'),clock=el('output','mono')
    const stack=el('div','row match-history')
    let playing=false,timer
    const quick=debounce(()=>v.preview.render(true),70)
    const fields={}
    function display(){
        slider.value=v.tick
        clock.textContent=v.tick+' / '+frames
        for(const [key,field] of Object.entries(fields)){
            if(field.valueAsNumber!==v.intent[key])field.value=v.intent[key]
        }
        for(const button of presets.children){
            const c=v.data.clips[button.dataset.preset]
            const selected=c&&JSON.stringify(intent(c))===JSON.stringify(v.intent)
            button.setAttribute('aria-pressed',!!selected)
        }
        const count=v.history.length
        previous.disabled=count===0
        add.disabled=count>=5||v.tick<=0
        stack.textContent=tr('第 '+(count+1)+' 段','Segment '+(count+1))
        v.plot.draw()
    }
    function pause(refine=true){
        clearTimeout(timer)
        quick.cancel()
        if(!playing)return
        playing=false
        play.replaceChildren(icon('Play',16))
        play.setAttribute('aria-pressed','false')
        if(refine)v.preview.render()
    }
    async function advance(){
        if(!playing||!v.current())return
        const at=performance.now()
        v.tick=Math.min(v.tick+3,frames)
        display()
        await v.preview.render(true)
        if(!playing||!v.current())return
        if(v.tick>=frames){pause();return}
        timer=setTimeout(advance,Math.max(0,50-performance.now()+at))
    }
    function seek(t,fast=false){
        if(!v.data)return
        pause(false)
        v.tick=clamp(t,0,frames)
        display()
        quick.cancel()
        if(fast)quick()
        else v.preview.render()
    }
    const play=btn('Play',tr('播放或暂停预览','Play or pause'),()=>{
        if(playing)return pause()
        if(v.tick===frames)v.tick=0
        quick.cancel()
        playing=true
        play.replaceChildren(icon('Pause',16))
        play.setAttribute('aria-pressed','true')
        return advance()
    })
    const reset=btn('RotateCcw',tr('清空预览步骤','Clear preview steps'),()=>{v.history=[];seek(0)})
    const add=btn('Plus',tr('追加切换步骤','Append a transition'),()=>{
        v.history.push({...v.intent,repeat:v.tick,library:v.scope,surface:v.surface})
        seek(6)
    },tr('追加','Append'),'solid',14)
    const previous=btn('ChevronLeft',tr('回到上一段','Previous segment'),()=>{
        const last=v.history.pop()
        if(!last)return
        v.intent={x:last.x,z:last.z,turn:last.turn}
        v.surface=last.surface
        v.syncSurface?.()
        v.scope=last.library
        v.syncScope?.()
        seek(last.repeat)
    })
    Object.assign(slider,{min:0,max:frames,step:1,className:'fill'})
    slider.oninput=()=>seek(slider.valueAsNumber,true)
    slider.onchange=()=>seek(slider.valueAsNumber)
    v.pause=pause
    v.direct=(data,fast=false)=>{
        v.intent={...v.intent,...data}
        seek(v.tick,fast)
    }
    for(const [key,title,short,max] of [['x',tr('向右速度','Right velocity'),'X',1000],['z',tr('向前速度','Forward velocity'),'Z',1000],['turn',tr('转向速度','Turn rate'),'°/s',1080]]){
        const row=el('label','row'),field=fields[key]=input(title,0,'number')
        Object.assign(field,{min:-max,max,step:'any'})
        field.onchange=()=>{
            if(!field.value||!field.reportValidity()){field.value=v.intent[key];return}
            v.direct({[key]:field.valueAsNumber})
        }
        row.append(span(short,'mono muted'),field)
        targets.append(row)
    }
    function populate(){
        presets.replaceChildren()
        for(const [i,c] of v.data.clips.entries()){
            if(c.velocity===undefined&&c.turn===undefined)continue
            const button=btn('',tr('试走 ','Walk ')+label(c),()=>v.direct(intent(c)),label(c),'solid',14)
            button.dataset.preset=i
            presets.append(button)
        }
        display()
    }
    /** Keep recorded profiles available through undo. Exclude them when the new asset has no sole. */
    const preview=s=>compatible(s,v.data.plant?.sole)
    v.motion=()=>[...v.history.map(s=>({...s,dt:1/60,surface:preview(s.surface)})),
        {...v.intent,dt:v.tick?1/60:0,repeat:v.tick||1,library:v.scope,surface:preview(v.surface)}]
    targets.append(presets)
    timeline.append(play,reset,slider,clock,previous,stack,add)
    panel.append(targets,timeline)
    return {panel,populate,display,get playing(){return playing},close(){pause(false);quick.cancel()}}
}
