import {act,state as S,$,el,btn,input,span,toast,textOf,modified,api,demo,tabFor,source} from './core.js'
import {panel} from './dialogs.js'
import {change,codeView} from './editor.js'
import {renameSites,scripts} from './symbols.js'
import {applyRename} from './batch-history.js'

function row(doc,site,i,previews) {
    const node=btn(null,'转到第 '+site.line+' 行',()=>$('modal').close('at-'+i),'','rename-hit row')
    const code=el('code','truncate')
    const next=el('ins')
    node.classList.toggle('decl',site.isDeclaration)
    const left=doc.slice(Math.max(site.from-38,site.from-site.column+1),site.from).trimStart()
    code.append(span(left,'rename-before'),el('mark','',doc.slice(site.from,site.to)),next,
        span(doc.slice(site.to,site.to+100).split('\n',1)[0],'rename-after truncate'))
    previews.push(next)
    node.append(span(site.line,'number'),code)
    if(site.isDeclaration)node.append(span('定义','small'))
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
    if(scripts().length!==watch.size)throw Error('工程文件已变化，请重新查看引用')
    for(const [path,text] of watch){
        if(source(path)!==text||!S.files.has(path))throw Error('草稿已变化 · '+path+'，请重新查看引用')
    }
}
async function apply(found,value){
    const pending=[]
    const edits=groupEdits(found,value)
    // Read and validate every participant before dispatching any edit.
    for(const [path,changes] of edits){
        const t=tabFor(path)||await act.open(path,'source',false)
        if(!t?.cm||!t.editable)throw Error('无法编辑 '+path)
        pending.push([t,changes])
    }
    if(found.watch){
        const {files}=await api('sources')
        if(Object.keys(files).some(p=>p.endsWith('.bid')&&!found.watch.has(p)))
            throw Error('脚本列表已变化，请刷新工程')
        for(const [path,text] of found.watch){
            if(files[path]!== (tabFor(path)?.saved??text))throw Error('文件已变化 · '+path+'，请刷新工程')
        }
    }
    current(found)
    for(const [tab] of pending)if(tabFor(tab.path)!==tab||textOf(tab)!==found.files.get(tab.path).text)
        throw Error('草稿已变化，请重新查看引用')
    applyRename(pending,change)
}
async function preview(tab,found,rename){
    const {item,sites,conflict,files}=found
    const title=rename?'重命名 Bid 符号':'Bid 引用'
    const doc=tab.cm.doc,name=item.name,body=el('div','stack')
    const path=el('div','row small muted')
    path.append(span(files.size>1?files.size+' 个文件':item.symbol.path,'fill truncate'),span(item.kind+'  ·  '+sites.length+' 处'))
    const form=el('div','row'),field=input('新名称',name),status=span('','muted small')
    status.setAttribute('role','status')
    field.maxLength=256;field.id='rename-name'
    form.append(field)
    const verify=btn('CircleCheck','用 Bid 检查修改后的草稿',async()=>{
        const value=field.value
        verify.disabled=true;status.classList.remove('error');status.textContent='正在检查 Bid 草稿…'
        try{
            current(found)
            const answer=await api('check',{path:item.symbol.path,files:drafts(found,value)})
            if(value!==field.value)return
            status.textContent=answer.ok?'Bid 草稿检查通过':answer.issues?.[0]?.message||'Bid 检查未通过'
            status.classList.toggle('error',!answer.ok)
        }catch(e){
            if(value===field.value){status.textContent=e.message;status.classList.add('error')}
        }finally{if(value===field.value)verify.disabled=!!conflict(value)}
    },'检查草稿','solid',14)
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
    if(sites.length>300)list.append(span('仅列出前 300 处，共 '+sites.length+' 处','muted small'))
    body.append(path)
    if(item.exported)body.append(span('导出名称也会改变，发布前请同步工程外的调用方。','muted small'))
    if(rename)body.append(form,status)
    body.append(list)
    const actions=[['','取消']]
    if(rename)actions.push(['apply','应用到草稿','primary','Pencil'])
    else if(tab.editable)actions.push(['rename','重命名','primary','Pencil'])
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
            status.textContent=reason||'一次撤销可还原全部 '+sites.length+' 处修改'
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
    if(S.tab!==tab||tab.cm.doc!==doc)throw Error('内容已经变化，请重新查看引用')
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
    toast('已重命名 '+sites.length+' 处 · '+field.value)
}
export async function symbolAction(rename=false) {
    const tab=S.tab
    const head=tab?.cm?.selection.main.head
    const word=tab?.cm?.wordAt(head)
    if(!word)return toast('请将光标放在标识符上')
    if(rename&&(!tab.editable||tab.kind!=='script'))return toast('请打开可编辑的 Bid 脚本')
    const found=tab.kind==='script'&&renameSites(tab.path,head)
    if(!found||found.reason){
        if(!rename)return act.search(tab.cm.sliceDoc(word.from,word.to),true)
        return toast(found?.reason||'请选择变量、形参或工程内的模块声明','error')
    }
    await preview(tab,found,rename)
}
