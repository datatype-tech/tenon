import {act,blank,btn,createAsset,debounce,el,file,on,span,state as S,textOf,tr} from './core.js'
import {change} from './editor.js'
import {abilityDebug} from './logic-debug.js'
import {isolateHistory} from './vendor.js'
import {encodeAbilities,parseAbilities,path,starter} from './ability-data.js'
import {channels,glyph,insert,sections,title} from './ability-edit.js'
import {preview} from './ability-preview.js'

/** Open the project-wide ability set, creating a playable template on the first visit. */
export async function openAbilities(){
    if(!file(path)){
        await createAsset({path,text:encodeAbilities(starter()),folder:false})
        await act.refresh()
    }
    await act.open(path,'visual')
}

function summary(key,r){
    if(key==='bindings')return channels[r.source]+' · '+r.key
    if(key==='abilities')return [r.button||tr('请求','Request'),...(r.cost?[r.resource+' −'+r.cost]:[]),...r.effects,...(r.impacts??[]).map(n=>'→ '+n)].join('  /  ')
    if(key==='attributes')return (r.min??0)+' – '+r.max+(r.period?'  /  '+r.regen+' @ '+r.period:'')
    if(key==='effects'){
        const text=r.attribute?r.attribute+' '+(r.amount>0?'+':'')+r.amount:r.tag
        return text+'  /  '+(r.duration?r.duration+tr(' 帧',' ticks'):tr('立即','Instant'))
    }
    return ''
}

/** Keep the draft, selection and preview scoped to the tab. Source edits rebuild the preview. */
export function showAbilities(tab,host){
    const root=el('div','logic-editor ab-editor stack'),bar=el('div','logic-tools row')
    const body=el('div','ab-body fill'),list=el('div','ab-list scroller')
    const pane=el('section','ab-preview scroller')
    const current=()=>tab===S.tab&&tab.abilities===v&&root.isConnected
    const changed=debounce(refresh,80)
    const v={tab,displaySample,section:tab.abilityGroup??'abilities',index:tab.abilityRow??0,changed,commit,select}
    const bench=preview(pane,v)
    function displaySample(inspect=false){
        if(!current()||!v.data)return
        const hit=abilityDebug.sample(v)?.values?.node
        if(v.section==='abilities')for(const card of list.querySelectorAll('.ab-entry')){
            card.classList.toggle('live',v.data.abilities[card.dataset.row]?.id===hit)
            card.dataset.probe=abilityDebug.nodeMode(card.title)
        }
        if(inspect)act.drawInspector()
        else v.renderObservation?.()
    }
    function select(section,index,show=false){
        if(!v.data||!current())return
        v.section=tab.abilityGroup=section
        v.index=tab.abilityRow=Math.max(0,Math.min(index,(v.data[section]?.length??0)-1))
        for(const item of bar.querySelectorAll('[data-section]'))
            item.setAttribute('aria-pressed',item.dataset.section===section)
        list.replaceChildren()
        const rows=v.data[section]??[]
        for(const [i,row] of rows.entries()){
            const name=title(section,row)
            const b=btn(glyph[section],name,()=>select(section,i,true),'','ab-entry',15)
            b.dataset.row=i
            const label=el('div','fill')
            label.append(span(name,'truncate bright'))
            const detail=summary(section,row)
            if(detail)label.append(span(detail,'truncate small muted'))
            b.append(label)
            b.setAttribute('aria-pressed',i===v.index)
            list.append(b)
        }
        if(!rows.length)list.append(span(tr('暂无记录','No records yet'),'ab-empty muted'))
        if(tab.editable){
            const add=tr('添加','Add ')+sections[section]
            list.append(btn('Plus',add,()=>commit(d=>insert(d,section)),add,'ab-add',14))
        }
        const active=list.children[v.index]
        if(rows.length)active.scrollIntoView({block:'nearest',inline:'nearest'})
        if(show&&rows.length)active.focus({preventScroll:true})
        bench.focus()
        v.renderObservation=null
        displaySample()
        S.asset=null
        act.inspect('auto',show&&!!rows.length)
    }
    function commit(fn){
        if(!current()||textOf(tab)!==v.source)throw Error(tr('技能文件已更改，请重试','Ability file changed. Try again.'))
        if(!tab.editable)throw Error(tr('只读技能文件','Read-only ability file'))
        const d=structuredClone(v.data),index=fn(d)
        const text=encodeAbilities(d)
        if(text===v.source)return
        change(tab,{changes:{from:0,to:tab.cm.doc.length,insert:text},userEvent:'abilities',
            annotations:isolateHistory.of('full')})
        if(Number.isInteger(index))v.index=index
        refresh()
        if(Number.isInteger(index))act.inspect('auto',true)
    }
    function refresh(){
        if(!current())return
        changed.cancel()
        v.source=textOf(tab)
        try{v.data=parseAbilities(v.source)}
        catch(error){
            v.data=null
            const alert=blank('CircleAlert',tr('无法打开技能系统','Unable to open abilities'),error.message)
            alert.append(btn('CodeXml',tr('修复源码','Fix source'),()=>act.open(path,'source'),tr('查看源码','View source'),'solid',14))
            root.replaceChildren(alert)
            act.drawInspector()
            return
        }
        if(!body.isConnected)root.replaceChildren(bar,body)
        bar.replaceChildren()
        for(const [key,label] of Object.entries(sections)){
            const b=btn(glyph[key],label,()=>select(key,0),label,'ab-tab',14)
            b.dataset.section=key
            b.append(span(v.data[key]?.length??0,'small muted mono'))
            bar.append(b)
        }
        bar.append(el('i','fill'),btn('SlidersHorizontal',tr('编辑属性','Edit properties'),()=>act.inspect('auto',true)))
        bench.reset()
        select(v.section,v.index)
    }
    list.onkeydown=event=>{
        if(!['ArrowUp','ArrowDown','Home','End'].includes(event.key))return
        event.preventDefault()
        const target={Home:0,End:Infinity,ArrowUp:v.index-1,ArrowDown:v.index+1}
        select(v.section,target[event.key],true)
    }
    tab.abilities=v
    body.append(list,pane)
    host.replaceChildren(root)
    refresh()
    return ()=>{
        changed.cancel()
        if(tab.abilities===v)delete tab.abilities
    }
}
on('change',tab=>tab.abilities?.changed())
