import {tr,el,span,btn,base,input,guard,act} from './core.js'
import {field,choice,axes,toggle} from './rig-input.js'
import {settings,kinds,actions,shapes,modes,defaults,zero,event,duration,unique,scheduled} from './fx-data.js'
import {keyAt} from './fx-keys.js'

function number(v,box,e,key){
    const [title,initial,min,max]=settings[key]
    const fallback=key==='end'?duration(v.data):initial
    field(box,title,e[key]??fallback,x=>v.change(item=>{item[key]=x}),[min,max,key==='burst'?1:'any'])
}
function system(v,box){
    const d=v.data
    field(box,tr('总时长（秒）','Duration (s)'),duration(d),x=>v.change((_,doc)=>{doc.duration=x}),[1/120,60,'any'])
    field(box,tr('随机种子','Random seed'),d.seed??42,x=>v.change((_,doc)=>{doc.seed=x}),[0,2147483645,1])
    toggle(box,tr('循环发射','Loop emission'),d.loop??true,x=>v.change((_,doc)=>{doc.loop=x}))
    axes(box,tr('环境风速','Wind'),d.wind??zero,x=>v.change((_,doc)=>{doc.wind=x}))
    const floor=d.floor??-1e6
    toggle(box,tr('地面碰撞','Floor collision'),floor!==-1e6,x=>v.change((_,doc)=>{doc.floor=x?0:-1e6}))
    if(floor!==-1e6)field(box,tr('地面高度','Floor height'),floor,x=>v.change((_,doc)=>{doc.floor=x}),[-1e6,1e6,'any'])
    box.append(btn('Plus',tr('添加发射器','Add emitter'),v.add,tr('添加发射器','Add emitter'),'solid'))
}

function color(v,box,e,key,title){
    const values=e[key]??defaults[key],peak=Math.max(1,...values)
    const value='#'+values.map(x=>Math.round((x/peak)**(1/2.2)*255).toString(16).padStart(2,'0')).join('')
    const pick=input(title+tr('拾色','Pick color'),value,'color')
    pick.onchange=guard(()=>v.change(next=>{
        next[key]=[1,3,5].map(i=>+((parseInt(pick.value.slice(i,i+2),16)/255)**2.2*peak).toFixed(5))
    }))
    axes(box,title,values,x=>v.change(next=>{next[key]=x}))
    const axesRow=box.lastChild
    axesRow.classList.add('fx-rgb')
    axesRow.querySelectorAll('span').forEach((s,i)=>{s.textContent='RGB'[i]})
    const label=el('div','row fx-color')
    axesRow.before(label)
    label.append(label.previousElementSibling,pick)
}

function attributes(v,e,box){
    const i=v.selected
    field(box,tr('名称','Name'),e.name,x=>v.change((next,d)=>{
        for(const row of d.emitters)if(row.source===next.name)row.source=x
        next.name=x
    }))
    toggle(box,tr('启用','Enabled'),e.enabled??true,x=>v.change(next=>{next.enabled=x}))
    choice(box,tr('粒子类型','Particle type'),Object.entries(kinds),e.type??defaults.type,x=>v.change(next=>{next.type=x}))
    const labels=v.data.emitters.slice(0,i).map(row=>row.name)
    const allowed=Object.entries(actions).filter(([k])=>!event(k)||labels.length)
    choice(box,tr('触发方式','Trigger'),allowed,e.trigger??defaults.trigger,x=>v.change(next=>{
        if(x!=='time'){
            if(next.keys)throw Error(tr('请先移除时间轴上的关键帧','Remove timeline keys first'))
            delete next.rate;delete next.start;delete next.end
            next.burst||=1
        }
        next.trigger=x
        if(event(x))next.source??=labels.at(-1)
        else delete next.source
    }))
    if(event(e.trigger))choice(box,tr('事件来源','Event source'),labels,e.source,x=>v.change(next=>{next.source=x}))
    if(e.trigger==='manual')box.append(btn('Zap',tr('模拟手动触发','Simulate manual trigger'),()=>v.preview(e.name),tr('模拟触发','Trigger'),'solid'))
    const actionsBar=el('div','row fx-actions')
    const clone=btn('CopyPlus',tr('复制发射器','Duplicate emitter'),()=>v.change((item,d)=>{
        d.emitters.splice(i+1,0,{...structuredClone(item),name:unique(d,item.name)})
        return i+1
    }),tr('复制','Copy'),'solid')
    clone.disabled=v.data.emitters.length>=32
    actionsBar.append(clone,el('div','fill'))
    for(const [dir,name] of [[-1,tr('上移','Move up')],[1,tr('下移','Move down')]]){
        const b=btn(dir<0?'ArrowUp':'ArrowDown',name+tr('发射器','Emitters'),()=>v.change((item,d)=>{
            d.emitters.splice(i,1)
            d.emitters.splice(i+dir,0,item)
            return i+dir
        }))
        b.disabled=!v.data.emitters[i+dir]
        actionsBar.append(b)
    }
    actionsBar.append(btn('Trash2',tr('删除发射器','Delete emitter'),()=>v.change((item,d)=>{
        if(d.emitters.some(row=>row.source===item.name))throw Error(tr('请先更改依赖此发射器的事件来源','Reassign dependent event sources first'))
        d.emitters.splice(i,1)
        return Math.min(i,d.emitters.length-1)
    })))
    box.append(actionsBar)
}

function clock(v,e,box){
    const i=keyAt(e,v.time)
    if(scheduled(e)){
        number(v,box,e,'start')
        number(v,box,e,'end')
        number(v,box,e,'rate')
    }
    number(v,box,e,'burst')
    choice(box,tr('发射区域','Spawn shape'),Object.entries(shapes),e.shape??'point',x=>v.change(next=>{next.shape=x}))
    if((e.shape??'point')!=='point')axes(box,tr('区域半径','Spawn radius'),e.extent??defaults.extent,x=>v.change(next=>{next.extent=x}))
    axes(box,tr('初始偏移','Initial offset'),e.offset??zero,x=>v.change(next=>{next.offset=x}))
    if(i<0)return
    const key=e.keys[i]
    box.append(span(tr('关键帧 · ','Keyframe · ')+v.time.toFixed(3)+' s','small warm'))
    choice(box,tr('插值','Interpolation'),Object.entries(modes),key.ease??'linear',x=>v.change(next=>{next.keys[i].ease=x}))
    field(box,tr('帧发射率','Emission rate'),key.rate??e.rate??0,x=>v.change(next=>{next.keys[i].rate=x}),[0,61440,'any'])
    axes(box,tr('帧偏移','Frame offset'),key.offset??e.offset??zero,x=>v.change(next=>{next.keys[i].offset=x}))
}

export function fxFields(root,v,group,heading){
    const e=v.data.emitters[v.selected]
    heading(root,'Sparkles',base(v.tab.path),tr('粒子系统 · ','Particle system · ')+v.data.emitters.length+tr(' 个发射器',' emitters'))
    if(!e)system(v,group(root,'SlidersHorizontal',tr('系统设置','System settings')))
    else{
        attributes(v,e,group(root,'Sparkles',tr('发射器','Emitters'),e.name))
        clock(v,e,group(root,'Clock3',tr('发射与空间','Emission and space')))
        const dynamics=group(root,'Orbit',tr('运动','Motion'))
        axes(dynamics,tr('初速度','Initial velocity'),e.velocity??defaults.velocity,x=>v.change(next=>{next.velocity=x}))
        for(const key of ['spread','lifetime','gravity','drag','turbulence','bounce'])number(v,dynamics,e,key)
        const optical=group(root,'Sun',tr('外观 · 线性 HDR','Appearance · Linear HDR'))
        for(const key of ['radius','endRadius','stretch','density'])number(v,optical,e,key)
        color(v,optical,e,'color',tr('初始颜色','Start color'))
        color(v,optical,e,'endColor',tr('结束颜色','End color'))
        root.append(btn('SlidersHorizontal',tr('粒子系统设置','Particle system settings'),()=>v.select(-1),tr('系统设置','System settings'),'solid'))
    }
    if(!v.tab.editable)for(const field of root.querySelectorAll('button,input,select'))field.disabled=true
}
