import {tr,$,el,span,btn} from './core.js'
import {panel} from './dialogs.js'
import {mergeLines,assembled} from './merge-lines.js'

function excerpt(label){
    const section=el('section','merge-excerpt')
    const code=el('pre')
    section.append(span(label),code)
    return {section,code}
}

/** Review independent edits together. Conflicting regions always need an explicit decision. */
export async function resolveMerge(name,ancestor,local,remote){
    const merge=mergeLines(ancestor,local,remote)
    const changes=merge.conflicts
    const root=el('div','merge-panel fill')
    const bar=el('div','row merge-bar')
    const state=span('','fill')
    state.setAttribute('aria-live','polite')
    const list=el('select')
    list.setAttribute('aria-label',tr('冲突位置','Conflict'))
    const previous=btn('ChevronLeft',tr('上一处冲突','Previous conflict'),()=>show(index-1))
    const next=btn('ChevronRight',tr('下一处冲突','Next conflict'),()=>show(index+1))
    const preview=btn('Eye',tr('预览合并结果','Preview merge'),()=>show(-1),tr('预览全文','Preview full text'),'solid')
    bar.append(state,list,previous,next,preview)
    const choices=el('div','merge-choices')
    const base=excerpt(tr('共同版本','Base')),disk=excerpt(tr('磁盘上的版本','Disk version')),draft=excerpt(tr('当前草稿','Current draft'))
    choices.append(base.section,disk.section,draft.section)
    const controls=el('div','row')
    controls.append(span(tr('合并结果','Merged'),'fill'),
        btn('Check',tr('采用磁盘版','Use disk'),()=>select('theirs'),tr('采用磁盘版','Use disk'),'solid'),
        btn('Check',tr('采用草稿','Use draft'),()=>select('ours'),tr('采用草稿','Use draft'),'solid'))
    const result=el('textarea','merge-result')
    result.setAttribute('aria-label',tr('合并结果','Merged'))
    result.spellcheck=false
    const tip=span('','muted')
    root.append(bar,choices,controls,result,tip)
    const answer=panel(tr('三方合并 · ','Three-way merge · ')+name,root,[['',tr('取消','Cancel')],['apply',tr('应用到草稿','Apply to draft'),'primary','Check']],'diff')
    const apply=$('modal').querySelector('[data-answer="apply"]')
    let index=0
    list.append(new Option(tr('全文预览','Full preview'),'-1'))
    changes.forEach((_,i)=>list.append(new Option('',String(i))))
    list.onchange=()=>show(Number(list.value))
    function status(){
        let open=0
        changes.forEach((h,i)=>{
            const ready=h.result!==undefined
            if(!ready)open++
            list.options[i+1].textContent=(ready?'✓ ':'')+tr('第 ','Entry ')+h.line+tr(' 行',' lines')
        })
        state.textContent=!changes.length?tr('未发现重叠修改','No overlapping changes'):open?tr('还有 ','Remaining · ')+open+tr(' 处冲突',' conflicts'):tr('全部冲突已解决','All conflicts resolved')
        apply.disabled=preview.disabled=list.options[0].disabled=!!open
        previous.disabled=index<=0
        next.disabled=index===changes.length-1
        list.value=String(index)
    }
    function show(i){
        const h=changes[i]
        index=i
        choices.hidden=controls.hidden=result.readOnly=!h
        if(h){
            for(const [node,text] of [[base,h.base],[disk,h.theirs],[draft,h.ours]]){
                node.code.textContent=text||tr('（空）','(empty)')
                node.code.classList.toggle('muted',!text)
            }
            result.value=h.result??h.ours
            tip.textContent=tr('逐处采用一个版本，或直接编辑下方结果。独立的修改会自动保留。','Pick a version for each conflict or edit the result below. Independent changes are preserved.')
        }else{
            result.value=assembled(merge)
            tip.textContent=tr('已合并双方的独立修改。应用后可撤销，保存时才会写入磁盘。','Independent changes merged. You can undo after applying. Changes reach disk when you save.')
        }
        result.scrollTop=0
        status()
    }
    function select(side){
        const current=changes[index]
        result.value=current.result=current[side]
        status()
    }
    result.oninput=()=>{
        changes[index].result=result.value
        status()
    }
    if(!changes.length)for(const item of [list,previous,next,preview])item.hidden=true
    show(changes.length?0:-1)
    return await answer==='apply'?assembled(merge):null
}
