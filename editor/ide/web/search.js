import {tr,state as S,act,el,span,btn,icon,input,guard,base,dir,file,source,emit,on,debounce,textOf,toast,tabFor,fileIcon} from './core.js'
import {replace} from './editor.js'
import {confirm} from './dialogs.js'
import {occurrences} from './symbols.js'
const config={value:'',sub:'',exact:false,whole:false,bid:false,replacing:false}
const escape=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')
let output,info,apply,caseToggle,wholeToggle,scriptToggle
function scan() {
    const value=config.value
    const results=[]
    if(!value)return {results,count:0}
    const ids=config.bid&&config.exact&&config.whole&&/^[A-Za-z_]\w*$/.test(value)
    const expr=new RegExp((config.whole?'(?<!\\w)':'')+escape(value)+(config.whole?'(?!\\w)':''),config.exact?'gu':'giu')
    let count=0
    for(const f of S.files.values()){
        if(!f.editable||config.bid&&f.kind!=='script')continue
        const text=source(f.path)
        if(!text)continue
        const matches=[]
        if(ids)matches.push(...occurrences(text,value).slice(0,5001))
        else for(const m of text.matchAll(expr)){matches.push(m.index);if(matches.length>5000)break}
        if(matches.length){
            results.push({f,text,matches})
            count+=matches.length
        }
        if(count>5000)break
    }
    return {results,count}
}
function render() {
    if(!output?.isConnected)return
    const {results,count}=scan()
    apply.disabled=count===0||count>5000
    info.textContent=!config.value?tr('查找工程内的文本和未保存更改','Search project files and unsaved changes'):count>5000?tr('匹配超过 5000 项，请缩小范围','Over 5,000 matches. Narrow your search.'):
        results.length+tr(' 个文件 · ',' files · ')+count+tr(' 处匹配',' matches')
    for(const [b,key] of [[caseToggle,'exact'],[wholeToggle,'whole'],[scriptToggle,'bid']])b.setAttribute('aria-pressed',config[key])
    const scroll=output.scrollTop
    output.replaceChildren()
    let total=0
    for(const {f,text,matches} of results){
        const head=btn(null,f.path,()=>act.open(f.path,'source'),f.path,'search-file')
        head.prepend(fileIcon(f,14));head.append(span(String(matches.length),'muted'))
        output.append(head)
        let line=1,last=0
        for(const pos of matches){
            if(++total>600){output.append(span(tr('仅显示前 600 项','Showing the first 600 matches'),'small muted'));return}
            line+=text.slice(last,pos).split('\n').length-1;last=pos
            const start=text.lastIndexOf('\n',pos-1)+1,end=text.indexOf('\n',pos),col=pos-start+1
            const before=text.slice(Math.max(start,pos-24),pos).trimStart()
            const after=text.slice(pos+config.value.length,end<0?pos+90:Math.min(end,pos+90))
            const row=el('button','search-hit'),content=span(before,'truncate')
            content.append(el('mark','',text.slice(pos,pos+config.value.length)),after)
            row.append(el('small','',line),content)
            const at=line,n=config.value.length
            row.onclick=guard(()=>act.goto(f.path,at,col,n))
            output.append(row)
        }
    }
    output.scrollTop=scroll
}
async function applyAll() {
    const {results,count}=scan()
    if(!count||count>5000)return
    if(results.length>100)throw Error(tr('一次最多替换 100 个文件，请缩小范围','Up to 100 files per replacement. Narrow your search.'))
    const {value,sub}=config
    const note=tr(
        '将 '+results.length+' 个文件中的 '+count+' 处 “'+value+'” 替换为 “'+sub+'”。\n文件会作为草稿打开，每个文件可以单独撤销。',
        'Replace '+count+' matches of “'+value+'” with “'+sub+'” in '+results.length+' files?\n'+
        'Files open as drafts. Undo each file separately.')
    if(!await confirm(tr('批量替换','Replace in files'),note,tr('替换为草稿','Replace in drafts')))return
    const opened=[]
    for(const {f,text,matches} of results){
        const doc=await act.open(f.path,'source',false)
        const parts=[]
        let prev=0
        for(const pos of matches){
            parts.push(text.slice(prev,pos),sub)
            prev=pos+value.length
        }
        opened.push({doc,text,newText:parts.join('')+text.slice(prev)})
    }
    if(opened.some(e=>textOf(e.doc)!==e.text))throw Error(tr('内容已经变化，请重新搜索','Content changed. Search again.'))
    for(const {doc,newText} of opened)replace(doc,newText)
    act.activate(opened[0].doc)
    toast(tr('已在草稿中替换 ','Replaced ')+count+tr(' 处',' occurrences in drafts'))
}
export function searchPane(body,actions) {
    const panel=el('div','stack fill')
    panel.id='search-pane'
    const toggle=(glyph,title,key)=>{
        const b=btn(glyph,title,()=>{config[key]=!config[key];render()},'','tiny')
        return b
    }
    const row=el('div','row search-btns'),lower=el('div','row'),query=input(tr('搜索工程','Search project'),config.value,'search')
    caseToggle=toggle('CaseSensitive',tr('区分大小写','Match case'),'exact')
    wholeToggle=toggle('WholeWord',tr('全词匹配','Whole words'),'whole')
    scriptToggle=toggle('Braces',tr('仅 Bid 脚本','Bid scripts only'),'bid')
    row.append(query,caseToggle,wholeToggle,scriptToggle)
    const sub=input(tr('替换为','Replace with'),config.sub)
    sub.oninput=()=>config.sub=sub.value
    apply=btn('ReplaceAll',tr('全部替换','Replace all'),applyAll)
    lower.append(sub,apply);lower.hidden=!config.replacing
    const mode=btn('Replace',tr('显示替换','Show replacement'),()=>{
        config.replacing=!config.replacing;lower.hidden=!config.replacing
        mode.setAttribute('aria-pressed',config.replacing)
        if(config.replacing)sub.focus()
    },'','tiny')
    mode.setAttribute('aria-pressed',config.replacing);actions.append(mode)
    info=el('small');output=el('div','scroller fill');output.id='search-results'
    panel.append(row,lower,info,output)
    body.append(panel)
    const update=debounce(render,120)
    query.oninput=()=>{config.value=query.value;update()}
    query.onkeydown=e=>{if(e.key==='Enter'){render();output.querySelector('.search-hit')?.click()}}
    render()
    query.focus();query.select()
}
export function search(value,identifier=false,replace=false) {
    if(value!==undefined)Object.assign(config,{value,exact:identifier,whole:identifier,bid:identifier})
    config.replacing=replace
    act.side('search')
}
on('index',render)
on('change',debounce(render,450))
