import {act,blank,btn,debounce,el,on,span,state as S,textOf,tr} from './core.js'
import {change} from './editor.js'
import {isolateHistory} from './vendor.js'
import {decodeCourse,encodeCourse,original,swap} from './lantern-data.js'

/** Draw steps in time order above the seven fixed docks in the game. */
export function showLantern(tab,host){
    const view=el('section','lantern-editor scroller')
    const active=()=>S.tab===tab&&view.isConnected
    const changed=debounce(refresh,65)
    const v={changed}
    let selected=tab.beacon??0,data,source
    function commit(next,index=selected){
        if(!active()||!tab.editable)return
        if(textOf(tab)!==source){refresh();return}
        const text=encodeCourse(next)
        if(text!==source)change(tab,{changes:{from:0,to:tab.cm.doc.length,insert:text},
            userEvent:'lantern',annotations:isolateHistory.of('full')})
        tab.beacon=selected=index
        refresh()
    }
    function move(to,index=to){
        const next=structuredClone(data)
        swap(next,selected,to)
        commit(next,index)
    }
    function toggle(){
        const next=structuredClone(data)
        next.jumps[selected]=!next.jumps[selected]
        commit(next)
    }
    function button(id,icon,label,click,disabled=false,cls='quay-tool'){
        const b=btn(icon,label,click,label,cls,14)
        b.dataset.action=id
        b.disabled=disabled
        return b
    }
    function stage(){
        const pier=el('div','quay-water')
        const line=el('div','quay-pier')
        for(let dock=1;dock<=7;dock++){
            const step=data.route.indexOf(dock),jump=data.jumps[step]
            const label=tr('灯位 ','Dock ')+dock+tr('，第 ',' · Step ')+(step+1)+tr(' 盏，',' · ')+
                (jump?tr('高位','Jump'):tr('低位','Ground'))
            const lamp=btn('',label,()=>move(step,selected),'','quay-lamp')
            lamp.dataset.dock=dock
            lamp.dataset.height=jump?'high':'low'
            lamp.setAttribute('aria-pressed',selected===step)
            lamp.disabled=!tab.editable
            lamp.append(span(step+1,'quay-order'),span(String(dock).padStart(2,'0'),'quay-dock'))
            line.append(lamp)
        }
        pier.append(line)
        return pier
    }
    function refresh(){
        if(!active())return
        changed.cancel()
        const focus=view.contains(document.activeElement)?document.activeElement.dataset:null
        source=textOf(tab)
        try{data=decodeCourse(source)}catch(error){
            const alert=blank('CircleAlert',tr('请检查港灯路线','Check the beacon route'),error.message)
            alert.append(button('source','CodeXml',tr('修复源码','Fix source'),()=>act.open(tab.path,'source')))
            view.replaceChildren(alert)
            return
        }
        const box=el('div','quay-frame')
        const head=el('div','quay-row')
        const title=el('div','fill')
        const standard=encodeCourse(data)===encodeCourse(original())
        title.append(span('NIGHT  /  QUAY','quay-tag'),el('h2','',tr('港灯路线','Beacon route')))
        head.append(title,button('reset','RotateCcw',tr('还原路线','Reset course'),()=>commit(original(),0),standard||!tab.editable),
            button('try','Play',tr('试玩','Play'),()=>act.run(),S.playing,'solid'))
        const steps=el('div','quay-steps')
        for(const [i,dock] of data.route.entries()){
            const name=tr('第 ','Step ')+(i+1)+tr(' 盏 · 灯位 ',' · Dock ')+dock
            const b=btn('',name,()=>{tab.beacon=selected=i;refresh()},'','quay-step')
            b.dataset.step=i
            b.setAttribute('aria-pressed',selected===i)
            b.append(span(String(i+1).padStart(2,'0')),span(data.jumps[i]?'↑':'—','quay-height'))
            steps.append(b)
        }
        const bar=el('div','quay-row')
        const current=tr('第 ','Step ')+(selected+1)+tr(' 盏 · 灯位 ',' · Dock ')+data.route[selected]
        const jump=data.jumps[selected]
        const height=button('height',jump?'ArrowUp':'ArrowDown',jump?tr('需要跳跃','Jump'):tr('地面','Ground'),toggle,!tab.editable)
        height.setAttribute('aria-pressed',jump)
        const status=span(current,'quay-current fill')
        status.setAttribute('aria-live','polite')
        bar.append(status,button('earlier','ChevronLeft',tr('提前','Earlier'),()=>move(selected-1),selected===0||!tab.editable),
            button('later','ChevronRight',tr('延后','Later'),()=>move(selected+1),selected===6||!tab.editable),height)
        const info=el('p','quay-info',tr('先选顺序，再点下方灯位交换。切换高度可让玩家跳起来点灯。',
            'Choose a step, then select a dock to swap beacons. Toggle the height to require a jump.'))
        const note=el('p','quay-note',standard?tr('原版路线 · 沿用个人最佳成绩','Original course · Uses the original personal best'):
            tr('自定路线 · 单独保存最佳成绩','Custom course · Separate personal best'))
        box.append(head,steps,stage(),bar,info,note)
        view.replaceChildren(box)
        if(focus)for(const key of ['step','action','dock']){
            if(focus[key]===undefined)continue
            const n=key==='step'?selected:focus[key]
            view.querySelector('[data-'+key+'="'+n+'"]')?.focus({preventScroll:true})
        }
    }
    tab.lantern=v
    host.replaceChildren(view)
    refresh()
    return ()=>{
        changed.cancel()
        if(tab.lantern===v)delete tab.lantern
    }
}
on('change',tab=>tab.lantern?.changed())
