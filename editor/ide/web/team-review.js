import {tr,el,span,btn,bytes,icon,input,modified} from './core.js'
import {actions} from './team-send.js'
import {differences} from './team-diff.js'

const labels={fields:tr('关卡字段','Level field'),json:tr('JSON 属性','JSON property'),lines:tr('文本行','Text line'),direct:tr('可直接应用','Ready to apply'),same:tr('两侧相同','Identical'),
    local:tr('保留本地','Keep local'),incoming:tr('采用传入','Take incoming'),file:tr('整份文件','Whole file')}
const writes=new Set(['add','edit','delete','merge'])

function conflict(ui,part,choose){
    const card=el('section','tm-clash'+(part.choice?' decided':'')),head=el('div','row')
    head.append(icon(part.choice?'CircleCheck':'TriangleAlert',15),
        el('h4','fill',part.field),span(part.choice?tr('已选择','Selected'):tr('请选择','Choose'),'tm-faint'))
    const values=el('div','tm-values')
    const original=el('div','tm-origin')
    original.append(span(tr('共同版本','Base')),el('code','',part.base??tr('无此字段','Field missing')))
    for(const [key,label] of [['local',tr('本地','Local')],['incoming',tr('传入','Incoming')]]){
        const chosen=part.choice===key
        const pick=ui.action(chosen?'CircleCheck':'Square',label,()=>choose(key),'tm-pick')
        pick.setAttribute('aria-pressed',chosen)
        pick.setAttribute('aria-label',part.field+' · '+label)
        pick.dataset.use=key
        pick.append(el('code','',part[key]??tr('已删除','Deleted')))
        values.append(pick)
    }
    card.append(head,original,values)
    return card
}

/** Keep choices in memory until the reviewer confirms. Every update is recomputed against
 * the original comparison on the server, including the exact disk revision of every path. */
export async function reviewChanges(ui,entry){
    const id=entry.id,plan=await ui.request('review',{id})
    const {files,version}=plan
    let choices=Object.create(null),selected,onlyPending=false
    ui.page(tr('审阅 · ','Review · ')+plan.label,()=>ui.home())
    const box=el('div','tm-review'),nav=el('div','tm-sidebar'),list=el('div','tm-paths scroller')
    const pane=el('div','tm-pane scroller'),tools=el('div','tm-search row'),query=input(tr('筛选文件','Filter files'))
    const filter=btn('TriangleAlert',tr('只看待选择','Unresolved only'),()=>{
        onlyPending=!onlyPending
        update()
    })
    const info=span('','tm-counter fill')
    const next=ui.action('ArrowRight',tr('下一处冲突','Next conflict'),()=>{
        const start=files.indexOf(selected)
        const item=[...files.slice(start+1),...files.slice(0,start+1)].find(f=>f.pending)
        if(item){query.value='';return focus(item)}
    })
    const submit=ui.action('CheckCheck',tr('应用改动','Apply changes'),commit,'primary')
    const reload=ui.action('RefreshCw',tr('重新审阅','Review again'),async()=>{
        if(!Object.keys(choices).length||await ui.ask(tr('重新审阅？','Review again?'),tr('将重新比较磁盘内容并清空本次选择。','Compares the saved files again and clears your choices.'),tr('重新审阅','Review again')))
            await reviewChanges(ui,entry)
    },'square')
    submit.dataset.teamApply=''
    query.oninput=update
    tools.append(query,filter);nav.append(tools,list);box.append(nav,pane)
    ui.body.append(box);ui.foot.append(info,reload,next,submit)

    function update(){
        const total=files.reduce((n,f)=>n+f.pending,0)
        const edits=files.filter(f=>writes.has(f.action))
        info.textContent=files.length+tr(' 个文件 · ',' files · ')+(total?total+tr(' 处待选择',' unresolved'):edits.length+tr(' 项将更新',' changes'))
        submit.disabled=!!total||!edits.length
        next.hidden=!total
        filter.setAttribute('aria-pressed',onlyPending)
        const prior=list.scrollTop
        list.replaceChildren()
        for(const f of files){
            if((onlyPending&&!f.pending)||!f.path.toLowerCase().includes(query.value.toLowerCase()))continue
            const row=ui.action(null,f.path,()=>focus(f),'tm-path')
            row.dataset.path=f.path
            row.setAttribute('aria-pressed',f===selected)
            row.prepend(span(actions[f.action],'tm-badge tm-'+f.action))
            if(f.pending)row.append(span(f.pending,'tm-number'))
            list.append(row)
        }
        if(!list.children.length)list.append(el('p','tm-neutral',tr('没有匹配的文件','No matching files')))
        list.scrollTop=prior
        list.querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest',inline:'nearest'})
    }

    async function focus(file,choice=choices[file.path]||'auto'){
        const path=file.path
        const proposed={...choices,[path]:choice}
        const response=await ui.request('review',{id,version,path,choices:proposed})
        const previous=selected===file?pane.scrollTop:0
        selected=file
        Object.assign(file,response.files[0])
        choices=proposed
        const mode=typeof choice==='object'?'auto':choice
        const top=el('div','tm-heading'),name=el('h3','',path),meta=el('div','tm-meta row')
        const bar=el('div','tm-options row')
        for(const [key,label] of [['auto',tr('自动合并','Auto-merge')],['local',tr('保留本地','Keep local')],['incoming',tr('采用传入','Take incoming')]]){
            const button=ui.action(null,label,()=>focus(file,key),'')
            button.setAttribute('aria-pressed',key===mode)
            button.dataset.mode=key
            bar.append(button)
        }
        const method=labels[file.method]
        meta.append(span(actions[file.action],'tm-badge tm-'+file.action),span(method),
            span(bytes(file.size)))
        top.append(name,meta,bar)
        pane.replaceChildren(top)
        if(file.reason)pane.append(el('p','tm-reason',file.reason+tr('，请整份选择。','. Choose the entire file.')))
        if(file.method!=='file')for(const part of response.detail.parts){
            const parts=typeof choice==='object'?choice:{}
            pane.append(conflict(ui,part,key=>focus(file,{...parts,[part.id]:key})))
        }
        pane.append(differences(file,response.detail))
        pane.scrollTop=previous
        update()
    }

    async function commit(){
        const edits=files.filter(f=>writes.has(f.action))
        if(!edits.length||files.some(f=>f.pending))return
        if(modified().length)throw Error(tr('本机有未保存改动，请先保存并重新审阅','Save local edits and review again'))
        const removed=edits.filter(f=>f.action==='delete').length
        const text=tr('将写入 ','Update ')+edits.length+tr(' 个文件，其中删除 ',' files, including ')+removed+tr(' 个。请确认来源可信。应用前会保存撤销记录。',' deletions. Verify the source. A recovery copy will be saved.')
        if(!await ui.ask(tr('应用已审阅的改动？','Apply reviewed changes?'),text,tr('确认应用','Apply')))return
        const result=await ui.request('apply',{id,version,choices})
        await ui.synchronize(result)
        await ui.home('undo')
    }
    await focus(files.find(f=>f.pending)||files[0])
}
