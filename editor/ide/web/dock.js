import {$,act,api,query,state as S,el,span,btn,icon,file,blank,base,dir,ext,bytes,on,guard,emit,log,toast,blob,
    time,tabFor,debounce,phone,demo} from './core.js'
import {assets,resources} from './resources.js'
import {openLinks} from './link-editor.js'
import {confirm} from './dialogs.js'
import {filterBar} from './explorer.js'
let forPath='',trash=false,token=0,queryText=''
function consoleLog(host) {
    const tools=el('div','dock-tools row'),list=el('div','dock-list scroller console-log')
    const render=()=>{
        const pinned=list.scrollTop+list.clientHeight>=list.scrollHeight-30
        list.replaceChildren()
        for(const entry of S.logs.filter(e=>e.text.toLowerCase().includes(queryText.toLowerCase()))){
            const line=el('div','log-row '+entry.level)
            line.append(span(entry.time,'muted'),span(entry.source,'source'),el('pre','',entry.text))
            list.append(line)
        }
        if(pinned)list.scrollTop=list.scrollHeight
    }
    const search=filterBar('筛选输出',queryText,v=>{queryText=v;render()})
    tools.append(search,span('','fill'),btn('Download','下载日志',()=>blob(
        S.logs.map(e=>e.time+' ['+e.source+'] '+e.text).join('\n'),'Tenon.log'),'','tiny',15),
        btn('Trash2','清空控制台',()=>{S.logs.length=0;render()},'','tiny',14))
    host.append(tools,list);list.id='console-log';list.render=render;render()
}
function problems(host) {
    const list=el('div','dock-list scroller')
    host.append(list)
    for(const issue of S.issues){
        const line=btn(issue.severity==='error'?'CircleX':issue.severity==='warning'?'TriangleAlert':'Info',issue.message,
            ()=>act.goto(issue.path,issue.line,issue.column),'','problem '+issue.severity,15)
        const location=issue.path+(issue.line?'  '+issue.line+':'+(issue.column||1):'')
        line.append(span(issue.message,'truncate fill'),span(issue.source,'muted'),span(location,'small muted truncate'))
        line.disabled=!file(issue.path)
        list.append(line)
    }
    if(!list.childElementCount)list.append(blank('CircleCheck','当前没有报告的问题',demo?'本机 SDK 支持 Bid 语法和类型检查。':''))
}
function references(host) {
    const path=forPath||S.asset||S.tab?.path
    const bar=el('div','row dock-tools')
    bar.append(icon('GitFork',15),span(path||'选择文件','truncate fill'),
        btn('Network','资源依赖图',()=>openLinks(path),'依赖图','solid',14),
        btn('RefreshCw','刷新引用',()=>act.refreshGraph(),'','tiny',14))
    if(!demo){
        const a=el('a','action small','资源报告')
        a.href='/assets';a.target='_blank';a.rel='noopener';a.append(icon('ExternalLink',14));bar.append(a)
    }
    const list=el('div','dock-list scroller')
    host.append(bar,list)
    if(!S.graph){list.append(blank('LoaderCircle','正在分析资源'));return}
    const edges=S.graph.edges.filter(e=>e.to===path||e.from===path)
    for(const edge of edges){
        const inbound=edge.to===path
        const link=inbound?edge.from:edge.to
        const row=btn(inbound?'ArrowLeft':'ArrowRight',edge.from+' → '+edge.to,()=>inbound&&edge.line?
            act.goto(link,edge.line):act.open(link),'','edge',15)
        row.append(span(edge.target?'场景内':inbound?'被引用':'依赖',inbound?'accent':'ok'),
            span(edge.target?edge.entity+' → '+edge.target:link,'truncate fill'),span(edge.target?'':edge.entity,'truncate muted'),
            span(edge.field,'truncate muted'),span(edge.line?'行 '+edge.line:'','muted'))
        row.disabled=!file(link)
        list.append(row)
    }
    if(!edges.length)list.append(blank('GitFork','没有找到静态资源引用','动态拼接的资源路径可能无法识别。'))
}
async function history(host,revision) {
    const t=S.tab
    const top=el('div','row dock-tools')
    for(const [label,type] of [['版本记录',false],['回收站',true]]){
        const b=btn(type?'Trash2':'History',label,()=>{trash=type;draw()},label,'',14)
        b.setAttribute('aria-pressed',trash===type);top.append(b)
    }
    if(!trash&&t)top.append(span(t.path,'truncate muted small'))
    const list=el('div','dock-list scroller')
    host.append(top,list)
    if(!trash&&!t?.editable){list.append(blank('FileText','打开可编辑的文档查看版本'));return}
    const rows=await api(trash?'trash':query('history',t.path))
    if(token!==revision)return
    for(const entry of rows){
        const row=el('div','history-row row')
        const folder=trash&&entry.directory,tag=folder?' · '+(entry.count||0)+' 项':''
        row.append(icon(folder?'Folder':trash?'Trash2':'Clock3',15),span(trash?entry.path+tag:base(t.path),'truncate fill'),
            span(bytes(entry.size),'muted small'),span(time(entry.time),'small muted'))
        if(trash)row.append(btn('RotateCcw','还原',async()=>{
            if(!await confirm(folder?'还原整个文件夹':'还原文件','将 '+entry.path+tag+' 放回原路径？','还原'))return
            await api('restore',{id:entry.id});await act.refresh();draw();toast('已还原 '+entry.path)
        },'还原','solid',14))
        else row.append(btn('GitCompare','对比和还原',async()=>{
            const snapshot=await api(query('history',t.path,{id:entry.id}))
            return act.diff(t,snapshot,true)
        },'比较','solid',14))
        list.append(row)
    }
    if(!rows.length)list.append(blank(trash?'Trash2':'History',trash?'回收站为空':'此文档暂时没有历史版本',
        trash?'':'每次保存前保留上一版，最多保留 32 版。'))
}
export function draw() {
    const host=$('dock-content')
    host.replaceChildren()
    const render={assets,console:consoleLog,problems,references,history}[S.layout.dock]
    token++
    if(render)guard(render)(host,token)
}
export function dockSetup(){
    resources()
    Object.assign(act,{openLinks,drawDock:draw,references(path){forPath=path;act.dock('references')}})
    on('active',()=>{
        forPath=''
        if(['history','references'].includes(S.layout.dock))draw()
    })
    on('files',draw)
    on('saved',()=>{if(S.layout.dock==='history')draw()})
    on('graph',()=>{if(S.layout.dock==='references')draw()})
    on('log',debounce(()=>$('console-log')?.render(),75))
    on('problems',()=>{if(S.layout.dock==='problems')draw()})
}
