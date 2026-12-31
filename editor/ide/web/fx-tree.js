import {tr,state as S,act,guard,icon,base,span,btn} from './core.js'
import {colors,actions} from './fx-data.js'

export const fxTab=()=>S.tab?.kind==='effect'&&S.tab.mode!=='source'?S.tab:null

export function fxHeader(body,add){
    const t=fxTab()
    const title=btn('Sparkles',tr('粒子系统设置','Particle system settings'),()=>{t.fx?.select(-1);act.inspect('auto',true)},base(t.path),'level-title',16)
    body.append(title)
    add('Plus',tr('新建发射器','New emitter'),()=>t.fx?.add())
}

export function fxTree(list,filter,treeRow){
    const v=fxTab()?.fx,data=v?.data
    if(!data)return
    const set=treeRow(tr('系统设置','System settings'),0,false,false,icon('SlidersHorizontal',14),v.selected<0,'system')
    set.onclick=()=>v.select(-1)
    set.dataset.emitter='system'
    list.append(set)
    for(const [i,e] of data.emitters.entries()){
        if(filter&&!e.name.toLowerCase().includes(filter.toLowerCase()))continue
        const symbol=icon(e.source?'GitFork':'Sparkles',14)
        symbol.style.color=colors[i%colors.length]
        const row=treeRow(e.name,0,false,false,symbol,i===v.selected,i)
        row.dataset.emitter=i
        row.title=(e.source?e.source+' · ':'')+actions[e.trigger||'time']
        row.onclick=()=>v.select(i)
        row.ondblclick=()=>act.inspect('auto',true)
        if(e.enabled===false)row.classList.add('muted')
        const button=btn(e.enabled===false?'EyeOff':'Eye',(e.enabled===false?tr('启用 ','Enable '):tr('禁用 ','Disable '))+e.name,null,'','tiny',14)
        button.disabled=!v.tab.editable
        button.onclick=event=>{
            event.stopPropagation()
            guard(()=>v.change((_,doc)=>{doc.emitters[i].enabled=e.enabled===false}))()
        }
        row.append(button)
        list.append(row)
    }
    if(!data.emitters.length)list.append(span(tr('点 + 新建发射器','Click + to create an emitter'),'small muted'))
}
