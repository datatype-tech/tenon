import {tr,act,state as S,$,el,btn,input,span,toast,textOf,modified,api,demo,tabFor,source} from './core.js'
import {panel} from './dialogs.js'
import {change,codeView} from './editor.js'
import {renameSites,scripts} from './symbols.js'
import {applyRename} from './batch-history.js'

function row(doc,site,i,previews) {
    const node=btn(null,tr('转到第 '+site.line+' 行','Go to line '+site.line),()=>$('modal').close('at-'+i),'','rename-hit row')
    const code=el('code','truncate')
    const next=el('ins')
    node.classList.toggle('decl',site.isDeclaration)
    const left=doc.slice(Math.max(site.from-38,site.from-site.column+1),site.from).trimStart()
    code.append(span(left,'rename-before'),el('mark','',doc.slice(site.from,site.to)),next,
        span(doc.slice(site.to,site.to+100).split('\n',1)[0],'rename-after truncate'))
    previews.push(next)
    node.append(span(site.line,'number'),code)
    if(site.isDeclaration)node.append(span(tr('定义','Definition'),'small'))
    return node
}
function groupEdits(found,next){
    const groups=new Map([...found.files.keys()].map(path=>[path,[]]))
    for(const {path,from,to} of found.sites)groups.get(path).push({from,to,insert:next})
    return groups
}
function drafts(found,value) {
    const keep=modified().filter(t=>!found.files.has(t.path)&&(t.kind==='script'||t.path==='bid.mod'))
    const drafts=keep.map(t=>({path:t.path,text:textOf(t)}))
    for(const [path,changes] of groupEdits(found,value)){
        const {text}=found.files.get(path),parts=[]
        let at=0
        for(const {from,to,insert} of changes){parts.push(text.slice(at,from),insert);at=to}
        parts.push(text.slice(at))
        drafts.push({path,text:parts.join('')})
    }
    return drafts
}
function current({watch}){
    if(!watch)return
    if(scripts().length!==watch.size)throw Error(tr('工程文件已变化，请重新查看引用','Project files changed. Check references again.'))
    for(const [path,text] of watch){
        if(source(path)!==text||!S.files.has(path))throw Error(tr('草稿已变化 · ','Draft changed · ')+path+tr('，请重新查看引用','. Check references again.'))
    }
}
async function apply(found,value){
    const pending=[]
    const edits=groupEdits(found,value)
    /** Read and validate every participant before dispatching any edit. */
    for(const [path,changes] of edits){
        const t=tabFor(path)||await act.open(path,'source',false)
        if(!t?.cm||!t.editable)throw Error(tr('无法编辑 ','Cannot edit ')+path)
        pending.push([t,changes])
    }
    if(found.watch){
        const {files}=await api('sources')
        if(Object.keys(files).some(p=>p.endsWith('.bid')&&!found.watch.has(p)))
            throw Error(tr('脚本列表已变化，请刷新工程','Script list changed. Refresh the project.'))
        for(const [path,text] of found.watch){
            if(files[path]!== (tabFor(path)?.saved??text))throw Error(tr('文件已变化 · ','File changed · ')+path+tr('，请刷新工程','. Refresh the project.'))
        }
    }
    current(found)
    for(const [tab] of pending)if(tabFor(tab.path)!==tab||textOf(tab)!==found.files.get(tab.path).text)
        throw Error(tr('草稿已变化，请重新查看引用','Draft changed. Check references again.'))
    applyRename(pending,change)
}
async function preview(tab,found,rename){
    const {item,sites,conflict,files}=found
    const title=rename?tr('重命名 Bid 符号','Rename Bid symbol'):tr('Bid 引用','Bid references')
    const doc=tab.cm.doc,name=item.name,body=el('div','stack')
    const path=el('div','row small muted')
    path.append(span(files.size>1?files.size+tr(' 个文件',' files'):item.symbol.path,'fill truncate'),span(item.kind+'  ·  '+sites.length+tr(' 处',' occurrences in drafts')))
    const form=el('div','row'),field=input(tr('新名称','New name'),name),status=span('','muted small')
    status.setAttribute('role','status')
    field.maxLength=256;field.id='rename-name'
    form.append(field)
    const verify=btn('CircleCheck',tr('用 Bid 检查修改后的草稿','Check edited draft with Bid'),async()=>{
        const value=field.value
        verify.disabled=true;status.classList.remove('error');status.textContent=tr('正在检查 Bid 草稿…','Checking Bid draft…')
        try{
            current(found)
            const answer=await api('check',{path:item.symbol.path,files:drafts(found,value)})
            if(value!==field.value)return
            status.textContent=answer.ok?tr('Bid 草稿检查通过','Bid draft checks passed'):answer.issues?.[0]?.message||tr('Bid 检查未通过','Bid checks failed')
            status.classList.toggle('error',!answer.ok)
        }catch(e){
            if(value===field.value){status.textContent=e.message;status.classList.add('error')}
        }finally{if(value===field.value)verify.disabled=!!conflict(value)}
    },tr('检查草稿','Check draft'),'solid',14)
    if(!demo)form.append(verify)
    const list=el('div','rename-sites scroller')
    const previews=[]
    sites.slice(0,300).forEach((s,i)=>{
        if(files.size>1&&sites[i-1]?.path!==s.path){
            const header=el('div','rename-file row',s.path)
            header.title=s.path
            list.append(header)
        }
        list.append(row(files.get(s.path).text,s,i,previews))
    })
    if(sites.length>300)list.append(span(tr('仅列出前 300 处，共 ','Showing the first 300 of ')+sites.length+tr(' 处',' occurrences in drafts'),'muted small'))
    body.append(path)
    if(item.exported)body.append(span(tr('导出名称也会改变，发布前请同步工程外的调用方。','This changes the exported name. Update external callers before release.'),'muted small'))
    if(rename)body.append(form,status)
    body.append(list)
    const actions=[['',tr('取消','Cancel')]]
    if(rename)actions.push(['apply',tr('应用到草稿','Apply to draft'),'primary','Pencil'])
    else if(tab.editable)actions.push(['rename',tr('重命名','Rename'),'primary','Pencil'])
    const result=panel(title+' · '+name,body,actions,'rename-box')
    if(rename){
        const apply=$('modal').querySelector('[data-answer=apply]')
        function update(){
            const reason=conflict(field.value)
            for(const cell of previews){
                cell.textContent=reason?'':field.value
                cell.parentElement.classList.toggle('rewrite',!reason)
            }
            apply.disabled=verify.disabled=!!reason
            status.textContent=reason||tr('一次撤销可还原全部 ','One undo restores all ')+sites.length+tr(' 处修改',' edits')
            status.classList.toggle('error',!!reason&&field.value!==name)
        }
        field.onkeydown=e=>{
            if(e.key==='Enter'&&!e.isComposing){e.preventDefault();if(!apply.disabled)apply.click()}
        }
        field.oninput=update
        update()
        field.focus();field.select()
    }
    const answer=await result
    if(!answer)return
    if(S.tab!==tab||tab.cm.doc!==doc)throw Error(tr('内容已经变化，请重新查看引用','Content changed. Check references again.'))
    current(found)
    if(answer.startsWith('at-')){
        const site=sites[+answer.slice(3)]
        return act.goto(site.path,site.line,site.column,name.length)
    }
    if(answer==='rename')return preview(tab,found,true)
    if(answer!=='apply'||!tab.editable)return
    const reason=conflict(field.value)
    if(reason)throw Error(reason)
    await apply(found,field.value)
    codeView()?.focus()
    toast(tr('已重命名 ','Renamed ')+sites.length+tr(' 处 · ',' matches · ')+field.value)
}
export async function symbolAction(rename=false) {
    const tab=S.tab
    const head=tab?.cm?.selection.main.head
    const word=tab?.cm?.wordAt(head)
    if(!word)return toast(tr('请将光标放在标识符上','Place the cursor on an identifier'))
    if(rename&&(!tab.editable||tab.kind!=='script'))return toast(tr('请打开可编辑的 Bid 脚本','Open an editable Bid script'))
    const found=tab.kind==='script'&&renameSites(tab.path,head)
    if(!found||found.reason){
        if(!rename)return act.search(tab.cm.sliceDoc(word.from,word.to),true)
        return toast(found?.reason||tr('请选择变量、形参或工程内的模块声明','Select a variable, parameter or project module declaration'),'error')
    }
    await preview(tab,found,rename)
}
