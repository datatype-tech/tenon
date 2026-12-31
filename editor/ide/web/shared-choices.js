import {tr,el,span,btn} from './core.js'
import {tick,owned} from './shared-session.js'

/** Partial choices stay on this exact pair of revisions until every overlap is resolved. */
export function conflictRows(container,t,s){
    const c=s.clash
    container.replaceChildren()
    container.hidden=!c
    if(!c)return
    const heading=el('h3','',tr('解决重叠修改','Resolve overlapping edits'))
    const count=span('')
    heading.append(count)
    const apply=btn('Check',tr('应用合并','Apply merge'),async()=>{
        await tick(t,'pulse',{choices:{...c.choices},against:c.against})
        if(!s.clash)await tick(t)
    },tr('应用合并','Apply merge'),'primary')
    apply.id='shared-apply'
    function update(){
        const pending=c.items.filter(item=>!c.choices[item.id]).length
        count.textContent=pending?tr('还需选择 ','Choices left · ')+pending+tr(' 处',' occurrences in drafts'):tr('已完成选择','Ready to merge')
        apply.disabled=!!pending||owned(s)
    }
    function row(item){
        const section=el('div','sh-conflict')
        const head=el('div','row sh-field')
        head.append(span(item.field,'truncate fill'),span(tr('基线 · ','Base · ')+(item.base??tr('未设置','Not configured')),'truncate'))
        section.append(head)
        const pair=el('div','sh-pair')
        for(const [key,label] of [['local',tr('我的修改','Mine')],['incoming',tr('共享草稿','Shared draft')]]){
            const node=btn(null,label,()=>{
                c.choices[item.id]=key
                for(const el of pair.children)el.setAttribute('aria-pressed',el===node)
                update()
            },'','sh-choice')
            node.id='shared-'+key+'-'+item.id
            node.setAttribute('aria-pressed',c.choices[item.id]===key)
            node.append(span(label),el('pre','scroller',item[key]??tr('已删除','Deleted')))
            pair.append(node)
        }
        section.append(pair)
        return section
    }
    container.append(heading,...c.items.map(row),apply)
    update()
}
