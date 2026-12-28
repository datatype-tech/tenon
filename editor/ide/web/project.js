import {state as S,act,$,api,base,ext,query,request,guard,log,emit,on,debounce,dirty,tabFor,file,toast,within,setting,demo,source} from './core.js'
import {addSources} from './link-sources.js'
import {importsFromScripts} from './symbols.js'
import {withLevels,levelsSetup} from './levels.js'
import {restorePair} from './panes.js'
import {remember,restorePosition} from './drafts.js'

export async function refreshSources() {
    const listing=await api('sources')
    S.sources=listing.files
    if(listing.truncated)log('全局搜索已达到 32 MiB 索引上限。','warning')
    emit('index');refreshGraph()
}
let scans=0,baseGraph
function updateGraph(){
    if(!baseGraph)return
    const data=addSources(withLevels(baseGraph),S.files,source,demo)
    S.graph={...data,edges:[...data.edges,...importsFromScripts()]}
    act.issues('assets',data.issues.map(i=>({path:i.file,line:i.line,column:1,source:'资源',severity:i.level,message:i.detail})))
    emit('graph')
}
async function graph() {
    refreshGraph.cancel()
    const revision=++scans
    try {
        const data=await api('graph')
        if(scans!==revision)return
        baseGraph=data;updateGraph();return S.graph
    } catch(e){log('无法读取资源引用 · '+e.message,'error')}
}
export const refreshGraph=debounce(graph,350)
function accept(data) {
    S.project=data
    S.files=new Map(data.items.map(f=>[f.path,f]))
}
export async function refresh(notify=false) {
    const data=await api('tree')
    const old=S.files
    accept(data)
    const changed=[]
    for(const t of [...S.tabs]){
        if(!t.editable)continue
        if(!S.files.has(t.path)){
            if(!t.removed)log('磁盘上已找不到文件 · '+t.path,'warning')
            t.removed=true;t.conflict=true;continue
        }
        if(t.removed||old.get(t.path)?.stamp!==S.files.get(t.path).stamp){
            t.removed=false
            changed.push(act.checkDisk(t))
        }
    }
    await Promise.allSettled(changed)
    if(S.layout.folder&&!S.files.has(S.layout.folder))S.layout.folder=''
    if(S.asset&&!S.files.has(S.asset))S.asset=null
    emit('files')
    refreshGraph();act.diagnoseSoon()
    await refreshSources()
    if(notify)toast('工程文件已刷新')
}
export async function moveTabs(before,after) {
    const active=S.tab?.path
    const relocated=S.tabs.filter(t=>within(t.path,before)).map(t=>[t,t.path.replace(before,()=>after),t.mode])
    for(const [tab] of relocated)await act.close(tab,true)
    emit('moved',{before,after})
    await refresh()
    for(const [tab,path,mode] of relocated)await act.open(path,mode,active===tab.path)
    if(S.tab)act.activate(S.tab)
}
export async function startProject(project) {
    accept(project)
    levelsSetup();on('levelIndex',updateGraph)
    const options=setting('settings')||{}
    Object.assign(S.settings,options)
    Object.assign(act,{refresh,refreshGraph,moveTabs,scanGraph:graph})
    const updateSources=debounce(updateGraph,400)
    for(const key of ['change','closed'])on(key,t=>{
        if(t.kind==='script'||t.path.endsWith('.film.json')||t.path==='tenon.assets'||t.kind==='hud')updateSources()
    })
    $('title').textContent=project.title
    $('engine').append(document.createTextNode(project.version))
    const files=[...S.files.values()]
    if(!S.files.has('assets'))S.layout.folder=''
    const level=files.find(f=>f.kind==='scene')?.path
    S.layout.side=level?'hierarchy':'files'
    S.layout.folder=setting('folder')??S.layout.folder
    if(S.layout.folder&&!S.files.has(S.layout.folder))S.layout.folder=''
    log(project.version+'  ·  '+project.title+'  ·  '+files.filter(f=>f.kind!=='dir').length+' 个文件')
    const tasks=[refreshSources(),api('sdk').then(data=>{S.sdk=data;emit('sdk')})]
    for(const task of tasks)task.catch(e=>log(e.message,'error'))
}
export async function resumeProject() {
    const session=setting('session')
    const scripts=[...S.files.values()].filter(f=>f.kind==='script'&&f.path!=='main.bid')
    const level=[...S.files.values()].find(f=>f.kind==='scene')?.path
    const gameplay=scripts.find(t=>t.path==='game.bid'||/\/(meridian|game|showcase|voyage)\.bid$/.test(t.path))||scripts[0]
    const motion=[...S.files.values()].find(f=>f.kind==='motion')?.path
    const film=[...S.files.values()].find(f=>f.path.endsWith('.film.json'))?.path
    const defaults=[level,motion,film,gameplay?.path,'main.bid'].filter(Boolean).map(path=>({path}))
    const tabs=(session?.tabs||defaults).filter(t=>t&&file(t.path)).slice(0,64)
    for(const info of tabs) {
        try {restorePosition(await act.open(info.path,info.mode,false),info)}
        catch(e){log(e.message,'error')}
    }
    restorePair(session?.pair)
    if(!S.tabs.length)await act.open('main.bid')
    else act.activate(tabFor(session?.active)||S.tabs[0])
    act.drawDock()
    refreshGraph()
    if(!demo)window.addEventListener('focus',debounce(guard(async()=>{
        if($('modal').open||S.job?.state==='working')return
        const next=await api('tree')
        if(next.items.length!==S.files.size||next.items.some(f=>file(f.path)?.stamp!==f.stamp))await refresh()
    }),450))
}
