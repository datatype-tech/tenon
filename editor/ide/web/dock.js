import {tr,$,act,api,query,state as S,el,span,btn,icon,file,blank,base,dir,ext,bytes,on,guard,emit,log,toast,blob,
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
    const search=filterBar(tr('筛选输出','Filter output'),queryText,v=>{queryText=v;render()})
    tools.append(search,span('','fill'),btn('Download',tr('下载日志','Download log'),()=>blob(
        S.logs.map(e=>e.time+' ['+e.source+'] '+e.text).join('\n'),'Tenon.log'),'','tiny',15),
        btn('Trash2',tr('清空控制台','Clear console'),()=>{S.logs.length=0;render()},'','tiny',14))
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
    if(!list.childElementCount)list.append(blank('CircleCheck',tr('当前没有报告的问题','No problems reported'),demo?tr('本机 SDK 支持 Bid 语法和类型检查。','The local SDK checks Bid syntax and types.'):''))
}
function references(host) {
    const path=forPath||S.asset||S.tab?.path
    const bar=el('div','row dock-tools')
    bar.append(icon('GitFork',15),span(path||tr('选择文件','Select file'),'truncate fill'),
        btn('Network',tr('资源依赖图','Asset dependencies'),()=>openLinks(path),tr('依赖图','Dependency graph'),'solid',14),
        btn('RefreshCw',tr('刷新引用','Refresh references'),()=>act.refreshGraph(),'','tiny',14))
    if(!demo){
        const a=el('a','action small',tr('资源报告','Asset report'))
        a.href='/assets';a.target='_blank';a.rel='noopener';a.append(icon('ExternalLink',14));bar.append(a)
    }
    const list=el('div','dock-list scroller')
    host.append(bar,list)
    if(!S.graph){list.append(blank('LoaderCircle',tr('正在分析资源','Analyzing assets')));return}
    const edges=S.graph.edges.filter(e=>e.to===path||e.from===path)
    for(const edge of edges){
        const inbound=edge.to===path
        const link=inbound?edge.from:edge.to
        const row=btn(inbound?'ArrowLeft':'ArrowRight',edge.from+' → '+edge.to,()=>inbound&&edge.line?
            act.goto(link,edge.line):act.open(link),'','edge',15)
        row.append(span(edge.target?tr('场景内','In scene'):inbound?tr('被引用','Used by'):tr('依赖','Depends on'),inbound?'accent':'ok'),
            span(edge.target?edge.entity+' → '+edge.target:link,'truncate fill'),span(edge.target?'':edge.entity,'truncate muted'),
            span(edge.field,'truncate muted'),span(edge.line?tr('行 ','Line ')+edge.line:'','muted'))
        row.disabled=!file(link)
        list.append(row)
    }
    if(!edges.length)list.append(blank('GitFork',tr('没有找到静态资源引用','No static asset references found'),tr('动态拼接的资源路径可能无法识别。','Dynamically generated paths may be missing.')))
}
async function history(host,revision) {
    const t=S.tab
    const top=el('div','row dock-tools')
    for(const [label,type] of [[tr('版本记录','Version history'),false],[tr('回收站','Trash'),true]]){
        const b=btn(type?'Trash2':'History',label,()=>{trash=type;draw()},label,'',14)
        b.setAttribute('aria-pressed',trash===type);top.append(b)
    }
    if(!trash&&t)top.append(span(t.path,'truncate muted small'))
    const list=el('div','dock-list scroller')
    host.append(top,list)
    if(!trash&&!t?.editable){list.append(blank('FileText',tr('打开可编辑的文档查看版本','Open an editable document to see its history')));return}
    const rows=await api(trash?'trash':query('history',t.path))
    if(token!==revision)return
    for(const entry of rows){
        const row=el('div','history-row row')
        const folder=trash&&entry.directory,tag=folder?' · '+(entry.count||0)+tr(' 项',' items'):''
        row.append(icon(folder?'Folder':trash?'Trash2':'Clock3',15),span(trash?entry.path+tag:base(t.path),'truncate fill'),
            span(bytes(entry.size),'muted small'),span(time(entry.time),'small muted'))
        if(trash)row.append(btn('RotateCcw',tr('还原','Restore'),async()=>{
            if(!await confirm(folder?tr('还原整个文件夹','Restore folder'):tr('还原文件','Restore file'),tr('将 ','Restore ')+entry.path+tag+tr(' 放回原路径？',' to its original location?'),tr('还原','Restore')))return
            await api('restore',{id:entry.id});await act.refresh();draw();toast(tr('已还原 ','Restored ')+entry.path)
        },tr('还原','Restore'),'solid',14))
        else row.append(btn('GitCompare',tr('对比和还原','Compare and restore'),async()=>{
            const snapshot=await api(query('history',t.path,{id:entry.id}))
            return act.diff(t,snapshot,true)
        },tr('比较','Compare'),'solid',14))
        list.append(row)
    }
    if(!rows.length)list.append(blank(trash?'Trash2':'History',trash?tr('回收站为空','Trash is empty'):tr('此文档暂时没有历史版本','No history for this document yet'),
        trash?'':tr('每次保存前保留上一版，最多保留 32 版。','Up to 32 previous versions are kept when you save.')))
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
