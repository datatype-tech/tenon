import {arrange,markHeaders,headers,exitPane,panesSetup,togglePair,paired} from './panes.js'
import {isTimeline} from './timeline-files.js'
import {$,act,base,btn,dir,el,ext,file,fileIcon,guard,icon,span,api,query,emit,state as S,tabFor,dirty,
    toast,setting,phone,demo,modified,log,names,textOf,typeOf,on,join} from './core.js'
import {navigation,locationOfTab,record} from './navigation.js'
import {menu,panel} from './dialogs.js'
import {discard,protectTabs,recover,remember} from './drafts.js'
import {codeView,prepare,setView,position,undo,cursor,markers} from './editor.js'
import {undoDepth,redoDepth} from './vendor.js'

export const visual=t=>t?.kind==='nav'&&t.text!==undefined||t?.kind==='scene'||t?.kind==='motion'||t?.kind==='timeline'||['controls','hud','graphics','material'].includes(t?.kind)||typeOf(t)==='model'&&t?.text!==undefined
async function load(path,mode) {
    const f=file(path)
    if(!f)throw Error('工程中找不到 '+path)
    if(f.kind==='dir'){act.folder(path);return}
    const text=f.editable||path.startsWith('$sdk/')
    const t=text?await api(query('document',path)):{...f}
    if(text&&['controls','hud','graphics','material'].includes(typeOf(t)))t.kind=typeOf(t)
    else if(text&&isTimeline(path,t.text))t.kind="timeline"
    t.saved=t.text
    t.mode=mode||(visual(t)||!text?'visual':'source')
    if(t.editable){
        const copy=await recover(path)
        if(copy&&(copy.text!==t.text||copy.fields?.size)){
            if(copy.fields?.size&&t.kind==='scene')Object.assign(t,{fields:copy.fields,fieldSource:copy.fieldSource})
            t.conflict=copy.revision!==t.revision
            t.text=copy.text
            log('已恢复本机草稿 · '+path,'info')
        }else if(copy)discard(path)
    }
    prepare(t)
    markers(t,S.issues)
    return t
}
const pending=new Map()
async function open(path,mode,focus=true) {
    if(!path)return
    let tab=tabFor(path)
    if(!tab){
        if(!pending.has(path))pending.set(path,load(path,mode).finally(()=>pending.delete(path)))
        tab=await pending.get(path)
        if(!tab)return
        if(!S.tabs.includes(tab))S.tabs.push(tab)
    }
    if(mode&&visual(tab))tab.mode=mode
    if(focus){act.hideDrawers();activate(tab)}
    return tab
}
function activate(t) {
    const old=S.tab
    if(old&&old!==t&&t?.kind!=='player'&&S.tabs.includes(old))record(locationOfTab())
    if(codeView()&&old)old.scroll=codeView().scrollDOM.scrollTop
    S.tab=t||null
    S.asset=null;S.inspecting='auto'
    const pair=arrange(old,t)
    remember();renderTabs()
    const empty=!t,game=t?.kind==='player',scene=t?.kind==='scene'
    const debugging=S.playing&&t?.kind==='script'
    const split=debugging?S.layout.liveSplit:!!pair||t?.mode==='split'&&visual(t)
    const code=t?.cm&&(t.mode==='source'||split)
    $('empty').hidden=!empty
    $('visual-pane').hidden=!scene||t.mode==='source'
    $('viewer').hidden=empty||game||scene||t.mode==='source'
    $('code').hidden=!code;$('game').hidden=!(game||debugging&&split)
    $('stage').classList.toggle('split',!!split);$('divider').hidden=!split
    headers(pair)
    $('modes').hidden=!visual(t);$('split').disabled=!visual(t)&&!debugging&&(!code||S.playing)
    $('split').title=debugging?'并排显示代码与游戏':pair?'合并编辑栏':visual(t)?'拆分代码与视口':'并排编辑文件'
    $('split').setAttribute('aria-label',$('split').title)
    if(visual(t))$('visual').childNodes[1].textContent=scene?'场景':t.kind==='nav'?'导航':t.kind==='motion'?'动画图':t.kind==='timeline'?'时间轴':t.kind==='controls'?'操作':t.kind==='hud'?'界面':t.kind==='graphics'?'画质':t.kind==='material'?'材质':'模型'
    for(const name of ['source','visual','split'])$(name).setAttribute('aria-pressed',t?.mode===name)
    if(debugging||pair)$('split').setAttribute('aria-pressed',!!split)
    $('crumb-bar').hidden=empty
    if(code)setView(t,pair)
    else setView()
    cursor()
    if(empty)welcome()
    else {
        crumbs(t)
        if(scene&&t.mode!=='source')guard(act.ensureScene)(t)
        if(!$('viewer').hidden)guard(act.viewAsset)(t)
        if((t.kind==='script'||scene)&&['hierarchy','files','library'].includes(S.layout.side)){
            S.layout.side=scene&&t.mode!=='source'?'hierarchy':t.path.startsWith('$sdk/')?'library':'files'
        }
    }
    document.title=(t?base(t.path)+' · ':'')+S.project.title+' — Tenon'
    emit('active',t)
    sync()
    if(t?.conflict)toast('磁盘与恢复的草稿版本不同，保存前请比较 · '+t.path,'error')
}
function welcome() {
    const w=$('welcome')
    w.replaceChildren(icon('Boxes',36),el('h2','',S.project.title),btn('Search','快速打开',()=>act.palette(),'快速打开  ·  Ctrl P','solid'),
        btn('FilePlus','新建脚本',()=>act.newFile('script',''),'新建 Bid 脚本','solid'))
}
function crumbs(t) {
    const row=$('crumbs')
    row.replaceChildren()
    let folder=''
    const parts=t.path.split('/')
    parts.forEach((part,i)=>{
        folder=join(folder,part)
        const path=folder,last=i===parts.length-1
        if(i)row.append(icon('ChevronRight',12))
        const node=btn(null,path,()=>last?act.tabMenu(t,node):act.reveal(path),part,'')
        if(last)node.prepend(fileIcon(t,14))
        row.append(node)
    })
}
function renderTabs() {
    const bar=$('tabs')
    bar.replaceChildren()
    for(const t of S.tabs) {
        const node=el('div','tab'+(t===S.tab?' active':''))
        node.title=t.path;node.tabIndex=0;node.setAttribute('role','tab')
        node.setAttribute('aria-selected',t===S.tab);node.dataset.path=t.path
        const cross=btn('X','关闭 '+base(t.path),null,'','tiny',13)
        cross.onclick=e=>{e.stopPropagation();guard(close)(t)}
        node.append(fileIcon(t),span(base(t.path),'truncate'),cross)
        node.onclick=()=>activate(t)
        node.onkeydown=e=>{if(e.key==='Enter'&&e.target===node)activate(t)}
        node.onauxclick=e=>{if(e.button===1)guard(close)(t)}
        node.oncontextmenu=e=>{e.preventDefault();act.tabMenu(t,e)}
        bar.append(node)
    }
    bar.querySelector('.active')?.scrollIntoView({block:'nearest',inline:'nearest'})
}
function sync() {
    markHeaders()
    const t=S.tab, count=modified().length
    const can=!!(t?.editable&&t.cm)
    $('undo').disabled=!can||!undoDepth(t.cm);$('redo').disabled=!can||!redoDepth(t.cm)
    $('save').classList.toggle('dirty',!!count)
    $('sync').classList.toggle('dirty',!!count)
    $('sync').replaceChildren(el('b'),span(count?count+' 个未保存':demo?'浏览器草稿':'已保存'))
    $('language').textContent=t&&t.cm?[(t.editable?'':'只读  ')+(ext(t.path)==='bid'?'Bid':ext(t.path).toUpperCase()),'UTF-8',t.eol].join('   '):names[t?.kind]||''
    for(const [i,node] of [...$('tabs').children].entries())node.classList.toggle('dirty',!!dirty(S.tabs[i]))
}
async function close(t=S.tab,force=false) {
    if(!t||!S.tabs.includes(t))return true
    if(t.kind==='player'&&!force){act.stop();return true}
    if(dirty(t)&&!force){
        const choice=await panel('关闭 '+base(t.path),el('p','dialog-text','保存尚未写入的更改？'),
            [['','取消'],['discard','放弃','solid danger'],['save','保存','primary']])
        if(!choice||choice==='save'&&!(await act.save(false,t)))return false
    }
    if(t.editable)discard(t.path)
    const at=S.tabs.indexOf(t),neighbor=exitPane(t)
    S.tabs.splice(at,1)
    if(neighbor)activate(neighbor)
    else if(t===S.tab)activate(S.tabs[Math.min(at,S.tabs.length-1)])
    else {renderTabs();remember();sync()}
    emit('closed',t)
    return true
}
async function go(path,line=1,column=1,length=0) {
    const here=S.tab?.path===path&&locationOfTab()
    const t=await open(path,'source')
    if(t?.cm){
        position(t,line,column,length)
        if(here)record(here,true)
    }
}
export function tabs(){
    new ResizeObserver(()=>$('tabs').querySelector('.active')?.scrollIntoView({block:'nearest',inline:'nearest'})).observe($('tabs'))
    Object.assign(act,{open,activate,close,goto:go,sync,renderTabs})
    navigation();panesSetup()
    S.layout.liveSplit=setting('game-split')!==false
    protectTabs()
    for(const mode of ['source','visual','split'])$(mode).onclick=()=>{
        if(S.playing&&mode==='split'&&S.tab?.kind==='script'){
            S.layout.liveSplit=!S.layout.liveSplit
            setting('game-split',S.layout.liveSplit)
            activate(S.tab)
        }else if(mode==='split'&&(paired()||!visual(S.tab)))togglePair()
        else if(visual(S.tab)){S.tab.mode=S.tab.mode===mode&&mode==='split'?'visual':mode;activate(S.tab)}
    }
    $('tab-more').onclick=()=>act.tabMenu(S.tab,$('tab-more'))
    $('undo').onclick=()=>undo(false);$('redo').onclick=()=>undo(true)
    $('new-tab').onclick=()=>act.newMenu($('new-tab'),'')
    on('change',sync)
    on('fields',sync)
}
