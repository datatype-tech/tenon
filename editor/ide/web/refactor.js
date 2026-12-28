import {act,state as S,$,el,btn,input,span,toast,textOf,modified,api,demo} from './core.js'
import {panel} from './dialogs.js'
import {change,codeView} from './editor.js'
import {index} from './symbols.js'
import {scopeIndex} from './bid-scope.js'

function row(doc,site,i,previews) {
    const line=doc.line(site.line)
    const node=btn(null,'转到第 '+site.line+' 行',()=>$('modal').close('at-'+i),'','rename-hit row')
    const code=el('code','truncate')
    const next=el('ins')
    node.classList.toggle('decl',site.isDeclaration)
    const left=doc.sliceString(Math.max(site.from-38,line.from),site.from).trimStart()
    code.append(span(left,'rename-before'),el('mark','',doc.sliceString(site.from,site.to)),next,
        span(doc.sliceString(site.to,Math.min(site.to+100,line.to)),'rename-after truncate'))
    previews.push(next)
    node.append(span(site.line,'number'),code)
    if(site.isDeclaration)node.append(span('定义','small'))
    return node
}
function drafts(tab,text) {
    const files=modified().filter(t=>t!==tab&&(t.kind==='script'||t.path==='bid.mod'))
    return [...files.map(t=>({path:t.path,text:textOf(t)})),{path:tab.path,text}]
}
async function preview(tab,found,rename){
    const {item,sites,conflict}=found
    const title=rename?'重命名 Bid 符号':'Bid 引用'
    const doc=tab.cm.doc,name=item.name,body=el('div','stack')
    const path=el('div','row small muted')
    path.append(span(tab.path,'fill truncate'),span(item.kind+'  ·  '+sites.length+' 处'))
    const form=el('div','row'),field=input('新名称',name),status=span('','muted small')
    status.setAttribute('role','status')
    field.maxLength=256;field.id='rename-name'
    form.append(field)
    const changes=()=>sites.map(({from,to})=>({from,to,insert:field.value}))
    const verify=btn('CircleCheck','用 Bid 检查修改后的草稿',async()=>{
        const value=field.value
        const text=tab.cm.changes(changes()).apply(doc).toString()
        verify.disabled=true;status.classList.remove('error');status.textContent='正在检查 Bid 草稿…'
        try{
            const answer=await api('check',{path:tab.path,files:drafts(tab,text)})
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
    sites.slice(0,300).forEach((s,i)=>list.append(row(doc,s,i,previews)))
    if(sites.length>300)list.append(span('仅列出前 300 处，共 '+sites.length+' 处','muted small'))
    body.append(path)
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
    if(answer.startsWith('at-')){
        const site=sites[+answer.slice(3)]
        return act.goto(tab.path,site.line,site.column,name.length)
    }
    if(answer==='rename')return preview(tab,found,true)
    if(answer!=='apply'||!tab.editable)return
    const reason=conflict(field.value)
    if(reason)throw Error(reason)
    change(tab,{changes:changes(),userEvent:'refactor.rename'})
    codeView()?.focus()
    toast('已重命名 '+sites.length+' 处 · '+field.value)
}
export async function symbolAction(rename=false) {
    const tab=S.tab
    const head=tab?.cm?.selection.main.head
    const word=tab?.cm?.wordAt(head)
    if(!word)return toast('请将光标放在标识符上')
    if(rename&&(!tab.editable||tab.kind!=='script'))return toast('请打开可编辑的 Bid 脚本')
    const found=tab.kind==='script'&&scopeIndex(index(tab.path)).focus(head)
    if(!found||found.reason){
        if(!rename)return act.search(tab.cm.sliceDoc(word.from,word.to),true)
        return toast(found?.reason||'请选择局部声明、形参或模块私有名称','error')
    }
    await preview(tab,found,rename)
}
