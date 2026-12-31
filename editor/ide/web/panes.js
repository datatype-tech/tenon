import {tr,$,state as S,act,el,span,btn,base,dir,dirty,file,fileIcon,phone,tabFor,toast} from './core.js'
import {chooser} from './dialogs.js'

const source=t=>!!t?.cm&&t.mode==='source'
export const paired=()=>!S.playing&&!!S.pair?.includes(S.tab)&&S.pair.every(source)
export function restorePair(paths){
    if(!Array.isArray(paths)||paths.length!==2||paths[0]===paths[1])return
    const tabs=paths.map(tabFor)
    if(tabs.every(source))S.pair=tabs
}
/** Normal navigation replaces just the focused document. A visual tool or
 * Play temporarily borrows the whole stage and leaves both tabs intact. */
export function arrange(old,tab){
    if(S.pair&&!S.pair.every(t=>source(t)&&S.tabs.includes(t)))S.pair=null
    if(S.pair&&source(tab)&&!S.playing){
        if(!S.pair.includes(tab))S.pair[S.pair.includes(old)?S.pair.indexOf(old):S.focusSide??1]=tab
        S.focusSide=S.pair.indexOf(tab)
    }
    return paired()?S.pair:null
}
function leave(t=S.tab){
    S.pair=null
    act.activate(t)
    if(!phone())act.focusCode()
}
export function exitPane(closed){
    if(!S.pair?.includes(closed))return
    const next=paired()?S.pair.find(t=>t!==closed):undefined
    S.pair=null
    return next
}
async function beside(other,path,slot=1,where){
    if(other.path===path){
        if(where)return act.goto(path,where.line,where.column||1)
        return toast(tr('请选择另一个文档','Select another document'))
    }
    const tab=await act.open(path,'source',false)
    if(!tab?.cm||!S.tabs.includes(other)||S.playing)return
    other.mode=tab.mode='source'
    S.pair=slot?[other,tab]:[tab,other]
    act.hideDrawers()
    if(where)await act.goto(path,where.line,where.column||1)
    else{
        act.activate(tab)
        if(!phone())act.focusCode()
    }
}
function choose(other,slot){
    const loaded=S.tabs.filter(t=>t.cm)
    const candidates=new Set(loaded.map(t=>t.path))
    for(const f of S.files.values())if(f.editable)candidates.add(f.path)
    for(const path of Object.keys(S.sdk))candidates.add(path)
    candidates.delete(other.path)
    chooser(tr('选择并排显示的文档','Choose a split view document'),query=>{
        const terms=query.toLowerCase().split(/\s+/)
        return [...candidates].filter(path=>terms.every(q=>path.toLowerCase().includes(q))).slice(0,120)
            .map(path=>({label:base(path),detail:(tabFor(path)?tr('已打开  ·  ','Open  ·  '):'')+dir(path),node:fileIcon(file(path)),
                run:()=>beside(other,path,slot)}))
    },tr('按名称或路径查找…','Find by name or path…'))
}
function pairWith(t){
    if(S.playing)return toast(tr('请先停止试玩','Stop play first'))
    if(!t?.cm||t===S.tab){
        if(!S.tab?.cm)return toast(tr('请先打开一个源文件','Open a source file first'))
        return choose(S.tab,1)
    }
    if(!S.tab?.cm)return choose(t,1)
    return beside(S.tab,t.path,paired()?1-S.focusSide:1)
}
export function togglePair(){
    if(paired())leave()
    else pairWith(S.tab)
}
const panes=['other-code','code']
export function markHeaders(){
    if(!paired())return
    for(const [i,tab] of S.pair.entries()){
        const host=$(panes[i])
        host.classList.toggle('active-pane',tab===S.tab)
        host.classList.toggle('modified-pane',!!dirty(tab))
    }
}
export function headers(pair){
    $('other-code').hidden=!pair
    $('stage').classList.toggle('paired',!!pair)
    for(const [i,id] of panes.entries()){
        const host=$(id),head=host.querySelector('.source-head')
        const t=pair?.[i]
        if(!t){head?.remove();continue}
        if(head?.tab===t&&head.dataset.path===t.path)continue
        const row=el('div','source-head row')
        row.tab=t;row.dataset.path=t.path
        const name=btn(null,t.path,()=>{
            act.activate(t)
            if(!phone())act.focusCode()
        },base(t.path),'source-title fill')
        name.prepend(fileIcon(t,14))
        name.append(span(dir(t.path),'truncate small muted'),el('i'))
        const partner=()=>S.pair[1-i]
        row.append(name,btn('ChevronDown',tr('更换文档','Change document'),()=>choose(partner(),i),'','tiny',14),
            btn('X',tr('收起此栏，保留标签','Hide pane and keep tabs'),()=>leave(partner()),'','tiny',14))
        head?.remove()
        host.prepend(row)
    }
    markHeaders()
}
export function panesSetup(){
    act.pairWith=pairWith
    act.showDefinition=symbol=>beside(S.tab,symbol.path,paired()?1-S.focusSide:1,symbol)
    for(const [i,id] of panes.entries()){
        const focus=e=>{
            if(!paired()||S.focusSide===i||!e.target.closest('.cm-editor'))return
            act.activate(S.pair[i])
        }
        $(id).addEventListener('pointerdown',focus,true)
        $(id).addEventListener('focusin',focus,true)
    }
}
