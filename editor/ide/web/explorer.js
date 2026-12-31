import {tr,$,act,file,dir,base,join,el,span,btn,icon,blank,ext,input,state as S,on,guard,dirty,tabFor,fileIcon,setting,
    emit,phone,within,toast,debounce} from './core.js'
import {draggable,drop} from './operations.js'
import {hierarchyView} from './hierarchy-views.js'
import {togglePick} from './selection.js'
import {menu} from './dialogs.js'
const expanded=new Set(['','game','assets','prefabs','$sdk','$sdk/engine'])
const folded=new Set()
const filters={}
const sections={files:tr('工程文件','Project files'),hierarchy:tr('场景层级','Scene hierarchy'),library:tr('引擎与文档','Engine and guides'),debug:tr('运行和调试','Run and debug'),search:tr('全局搜索','Search in project')}
export const entities={group:'Folder',camera:'Camera',sky:'Cloud',sun:'Sun',point:'Lightbulb',light:'Lightbulb',spot:'Lightbulb',
    rect:'Lightbulb',terrain:'Map',effect:'Sparkles',model:'Cuboid',material:'SwatchBook',plane:'Layers',cylinder:'Cylinder',ring:'Circle',sphere:'CircleDot',level:'Box'}
function treeRow(name,depth,branch,open,marker,selected,id) {
    const row=el('div','tree-row row'+(selected?' current':''))
    row.dataset.id=id;row.tabIndex=0;row.style.setProperty('--level',depth)
    row.setAttribute('role','treeitem');row.setAttribute('aria-selected',selected)
    const arrow=el('span','tree-arrow')
    if(branch){
        arrow.append(icon(open?'ChevronDown':'ChevronRight',13))
        row.setAttribute('aria-expanded',open)
    }
    row.append(arrow,marker,span(name,'truncate fill'))
    row.onkeydown=e=>{
        if(e.target!==row)return
        if(e.key==='Enter'||e.key===' '){
            e.preventDefault()
            row.dispatchEvent(new MouseEvent('click',{bubbles:true,ctrlKey:e.ctrlKey,metaKey:e.metaKey,shiftKey:e.shiftKey}))
        }
        if(e.key==='ArrowDown'||e.key==='ArrowUp') {
            e.preventDefault();(e.key==='ArrowDown'?row.nextElementSibling:row.previousElementSibling)?.focus()
        }
        if(branch&&e.key===(open?'ArrowLeft':'ArrowRight'))arrow.click()
    }
    return row
}
export function pathsTree(paths){
    const rows=new Map()
    for(const path of paths){
        for(let root=dir(path);root;root=dir(root))rows.set(root,{path:root,kind:'dir'})
        rows.set(path,file(path))
    }
    return [...rows.values()].filter(Boolean)
}
function filesTree(list,filter,library) {
    const entries=library?pathsTree(Object.keys(S.sdk)):[...S.files.values()]
    const map=new Map(),results=[]
    const key=filter.toLowerCase()
    for(const f of entries){
        if(key&&!f.path.toLowerCase().includes(key))continue
        const root=key?'':dir(f.path)
        if(!map.has(root))map.set(root,[])
        map.get(root).push(f)
    }
    const compare=(a,b)=>Number(b.kind==='dir')-Number(a.kind==='dir')||base(a.path).localeCompare(base(b.path),'en')
    function append(root,depth) {
        for(const f of (map.get(root)||[]).sort(compare)) {
            const path=f.path,folder=f.kind==='dir',open=expanded.has(path)
            const row=treeRow(key?path:base(path),depth,folder&&!key,open,fileIcon(f,15,open),S.tab?.path===path,path)
            row.title=path
            if(dirty(tabFor(path)))row.append(span('●','accent small'))
            else if(S.issues.some(i=>i.path===path&&i.severity==='error'))row.append(icon('CircleAlert',13))
            row.onclick=guard(async()=>{
                if(!folder)return act.open(path)
                if(key){filters[S.layout.side]='';act.reveal(path);return}
                if(open)expanded.delete(path);else expanded.add(path)
                refreshTree()
            })
            if(!library||!folder)row.oncontextmenu=e=>{e.preventDefault();act.fileMenu(f,e)}
            if(!library){
                draggable(row,f)
                if(folder)drop(row,path)
                const keys=row.onkeydown
                row.onkeydown=e=>{
                    if(e.key==='F2')guard(act.rename)(f)
                    else if(e.key==='Delete')guard(act.remove)(f)
                    else keys(e)
                }
            }
            results.push(row)
            if(open&&!key&&folder)append(path,depth+1)
        }
    }
    append('',0)
    if(!results.length)list.append(blank(key?'Search':'Folder',key?tr('没有匹配的文件','No matching files'):tr('正在读取模块…','Reading modules…')))
    else list.append(...results)
    if(!library)drop(list,'')
}
function refreshTree() {
    const list=$('side-tree'),side=S.layout.side
    if(!list)return
    const y=list.scrollTop
    list.replaceChildren()
    const view=hierarchyView(side)
    if(view)view.tree(list,filters[view.key]||'',treeRow,entities)
    else if(side==='hierarchy')act.hierarchy(list,filters[side]||'',treeRow,folded)
    else filesTree(list,filters[side]||'',side==='library')
    list.scrollTop=y
}
function reveal(path) {
    const name=path.startsWith('$sdk')?'library':'files'
    filters[name]=''
    for(let root=path;root;root=dir(root))expanded.add(root)
    act.side(name)
    const row=[...$('side-tree').children].find(r=>r.dataset.id===path)
    row?.scrollIntoView({block:'nearest'})
    row?.focus({preventScroll:true})
}
export function filterBar(text,value,fn) {
    const field=input(text,value||'','search')
    const search=el('div','tree-filter row')
    search.append(icon('Search',14),field)
    field.oninput=()=>fn(field.value.trim())
    return search
}
function drawSide(){
    const name=S.layout.side,head=$('side-title'),body=$('side-content')
    if(!sections[name])return
    head.querySelector('h2').textContent=sections[name]
    const actions=head.querySelector('.mini')
    body.replaceChildren();actions.replaceChildren()
    if(name==='debug'||name==='search')return act[name+'Pane'](body,actions)
    const add=(key,title,fn)=>actions.append(btn(key,title,fn,'','tiny',15))
    if(name==='files'){
        add('FilePlus',tr('新建文件','New file'),e=>act.newMenu(e.target.closest('button'),dir(S.tab?.path)))
        add('FolderPlus',tr('新建文件夹','New folder'),()=>act.newFile('dir',''))
        add('RefreshCw',tr('刷新','Refresh'),()=>act.refresh(true))
    }
    const hierarchy=name==='hierarchy',view=hierarchyView(name),plain=!view
    if(view){
        if(view.title)head.querySelector('h2').textContent=view.title
        view.header(body,add)
    }
    else if(name==='hierarchy'){
        const multi=btn('CheckCheck',tr('多选实体 · Ctrl 单击增减，Shift 单击连续选择','Ctrl-click to toggle an entity, Shift-click to select a range'),()=>togglePick(),'','tiny',15)
        multi.id='multi-pick'
        multi.setAttribute('aria-pressed',!!S.multiPick)
        actions.append(multi)
        add('Plus',tr('添加实体','Add entity'),e=>act.entityMenu(e.target.closest('button')))
        const scene=S.scene?.path
        const title=btn('Box',scene||tr('选择场景','Select scene'),e=>act.sceneMenu(e.target.closest('button')),scene?base(scene):tr('选择场景','Select scene'),'level-title',16)
        title.append(icon('ChevronDown',13));body.append(title)
    }
    if(plain)add('ChevronsDownUp',tr('折叠全部','Collapse all'),()=>{
        if(name==='hierarchy')S.scene?.nodes.slice(1).forEach(n=>folded.add(n.name))
        else expanded.clear()
        refreshTree()
    })
    const key=view?.key||name
    const hint=view?.hint||(hierarchy?tr('筛选实体','Filter entities'):tr('筛选文件','Filter files'))
    const bar=filterBar(hint,filters[key],value=>{filters[key]=value;refreshTree()})
    const list=el('div','tree fill scroller')
    list.id='side-tree';list.setAttribute('role','tree')
    if(hierarchy&&plain)list.setAttribute('aria-multiselectable','true')
    body.append(bar,list)
    refreshTree()
}
function findEntity(name){
    filters.hierarchy=''
    const parent=new Map(S.scene.nodes.map(n=>[n.name,n.parent]))
    for(let p=parent.get(name);p;p=parent.get(p))folded.delete(p)
    act.side('hierarchy',!phone())
    $('side-tree')?.querySelector('.current')?.scrollIntoView({block:'nearest'})
}
export function explorer(){
    Object.assign(act,{drawSide,refreshTree,reveal,findEntity})
    on('sdk',()=>{if(S.layout.side==='library')refreshTree()})
    on('active',()=>{
        if(!['search','debug'].includes(S.layout.side))drawSide()
        act.updateLayout()
        $('side-tree')?.querySelector('.current')?.scrollIntoView({block:'nearest'})
    })
    on('change',debounce(refreshTree,400))
    for(const name of ['files','saved','problems'])on(name,refreshTree)
    on('scene',()=>{
        if(S.layout.side==='hierarchy'){
            drawSide()
            $('side-tree')?.querySelector('.current')?.scrollIntoView({block:'nearest'})
        }
    })
    on('select',()=>{
        /** Specialized views own their selection and use different row identifiers. */
        if(S.layout.side!=='hierarchy'||hierarchyView(S.layout.side)||!S.scene)return
        for(const r of $('side-tree')?.children||[]){
            const active=S.scene.selection.has(r.dataset.id)
            r.setAttribute('aria-selected',active)
            r.classList.toggle('current',active)
            r.classList.toggle('lead',r.dataset.id===S.selected)
            if(r.dataset.id===S.selected)r.scrollIntoView({block:'nearest'})
        }
    })
}
