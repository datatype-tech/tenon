import {arrange,markHeaders,headers,exitPane,panesSetup,togglePair,paired} from './panes.js'
import {isTimeline} from './timeline-files.js'
import {tr,$,act,base,btn,dir,el,ext,file,fileIcon,guard,icon,span,api,query,emit,state as S,tabFor,dirty,
    toast,setting,phone,demo,modified,log,names,textOf,typeOf,on,join,structuredKinds} from './core.js'
import {navigation,locationOfTab,record} from './navigation.js'
import {menu,panel} from './dialogs.js'
import {discard,protectTabs,recover,remember} from './drafts.js'
import {codeView,prepare,setView,position,undo,cursor,markers} from './editor.js'
import {undoDepth,redoDepth} from './vendor.js'

export const visual=t=>t?.kind==='nav'&&t.text!==undefined||t?.kind==='scene'||t?.kind==='motion'||t?.kind==='timeline'||structuredKinds.includes(t?.kind)||typeOf(t)==='model'&&t?.text!==undefined
async function load(path,mode) {
    const f=file(path)
    if(!f)throw Error(tr('工程中找不到 ','Missing from project · ')+path)
    if(f.kind==='dir'){act.folder(path);return}
    const text=f.editable||path.startsWith('$sdk/')
    const t=text?await api(query('document',path)):{...f}
    if(text&&structuredKinds.includes(typeOf(t)))t.kind=typeOf(t)
    else if(text&&isTimeline(path,t.text))t.kind="timeline"
    t.saved=t.text
    t.mode=mode||(visual(t)||!text?'visual':'source')
    if(t.editable){
        const copy=await recover(path)
        if(copy&&(copy.text!==t.text||copy.fields?.size)){
            if(copy.fields?.size&&t.kind==='scene')Object.assign(t,{fields:copy.fields,fieldSource:copy.fieldSource})
            t.conflict=copy.revision!==t.revision||!!copy.conflict
            if(t.conflict)t.mergeBase=copy.base
            t.text=copy.text
            log(tr('已恢复本机草稿 · ','Local draft restored · ')+path,'info')
        }else if(copy)discard(t)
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
    if(focus){act.hideDrawers();await activate(tab)}
    return tab
}
/** Preserve immediate tab switching while letting authoring commands await the new scene. */
function activate(t) {
    let ready
    const old=S.tab
    if(old&&old!==t&&t?.kind!=='player'&&S.tabs.includes(old))record(locationOfTab())
    if(codeView()&&old)old.scroll=codeView().scrollDOM.scrollTop
    S.tab=t||null
    S.asset=null;S.inspecting='auto'
    const pair=arrange(old,t)
    remember();renderTabs()
    const empty=!t,game=t?.kind==='player',scene=t?.kind==='scene'
    const graph=S.playing&&['logic','behavior','abilities'].includes(t?.kind)&&t.mode==='visual'
    const debugging=S.playing&&t?.kind==='script'
    const split=debugging?S.layout.liveSplit:!!pair||t?.mode==='split'&&visual(t)
    const code=t?.cm&&(t.mode==='source'||split)
    const live=graph&&S.layout.logicSplit!==false
    $('stage').classList.toggle('logic-live',live)
    $('empty').hidden=!empty
    $('visual-pane').hidden=!scene||t.mode==='source'
    $('viewer').hidden=empty||game||scene||t.mode==='source'
    $('code').hidden=!code;$('game').hidden=!(game||live||debugging&&split)
    $('stage').classList.toggle('split',!!(split||live));$('divider').hidden=!split&&!live
    headers(pair)
    $('modes').hidden=!visual(t);$('split').disabled=!visual(t)&&!debugging&&(!code||S.playing)
    $('split').title=graph?(t.kind==='abilities'?tr('并排显示技能与游戏','Show abilities beside game'):t.kind==='behavior'?tr('并排显示行为树与游戏','Show behavior tree beside game'):tr('并排显示逻辑图与游戏','Show logic graph beside game'))
        :debugging?tr('并排显示代码与游戏','Show code beside game'):pair?tr('合并编辑栏','Merge editor panes')
        :visual(t)?tr('拆分代码与视口','Split code and viewport'):tr('并排编辑文件','Open side by side')
    $('split').setAttribute('aria-label',$('split').title)
    if(visual(t))$('visual').childNodes[1].textContent=scene?tr('场景','Scene'):t.kind==='world'?tr('分区','World'):t.kind==='nav'?tr('导航','Navigation'):t.kind==='motion'?tr('动画图','Animation graph')
        :t.kind==='timeline'?tr('时间轴','Timeline'):t.kind==='controls'?tr('操作','Controls'):t.kind==='hud'?tr('界面','UI'):t.kind==='behavior'?tr('行为树','Behavior tree')
        :t.kind==='logic'?tr('逻辑','Logic'):t.kind==='graphics'?tr('画质','Graphics'):t.kind==='material'?tr('材质','Material'):t.kind==='terrain'?tr('地形','Terrain'):t.kind==='physics'?tr('物理','Physics')
        :t.kind==='lantern'?tr('路线','Route'):t.kind==='abilities'?tr('技能','Abilities'):t.kind==='effect'?tr('特效','FX'):t.kind==='match'?tr('匹配','Match'):t.kind==='rig'?tr('骨骼','Rig'):tr('模型','Model')
    for(const name of ['source','visual','split'])$(name).setAttribute('aria-pressed',t?.mode===name)
    if(debugging||pair||graph)$('split').setAttribute('aria-pressed',!!(split||live))
    $('crumb-bar').hidden=empty
    if(code)setView(t,pair)
    else setView()
    cursor()
    if(empty)welcome()
    else {
        crumbs(t)
        if(scene&&t.mode!=='source')ready=guard(act.ensureScene)(t)
        if(!$('viewer').hidden)guard(act.viewAsset)(t)
        if((t.kind==='script'||scene||['match','rig','effect','physics','terrain'].includes(t.kind))&&['hierarchy','files','library'].includes(S.layout.side)){
            S.layout.side=(scene||['match','rig','effect','physics','terrain'].includes(t.kind))&&t.mode!=='source'?'hierarchy':t.path.startsWith('$sdk/')?'library':'files'
        }
    }
    document.title=(t?base(t.path)+' · ':'')+S.project.title+' — Tenon'
    emit('active',t)
    sync()
    if(t?.conflict)toast(tr('磁盘与恢复的草稿版本不同，保存前请比较 · ','The disk version differs from your draft. Compare before saving · ')+t.path,'error')
    return ready
}
function welcome() {
    const w=$('welcome')
    w.replaceChildren(icon('Boxes',36),el('h2','',S.project.title),btn('Search',tr('快速打开','Quick Open'),()=>act.palette(),tr('快速打开  ·  Ctrl P','Quick Open  ·  Ctrl P'),'solid'),
        btn('FilePlus',tr('新建脚本','New script'),()=>act.newFile('script',''),tr('新建 Bid 脚本','New Bid script'),'solid'))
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
        const cross=btn('X',tr('关闭 ','Close ')+base(t.path),null,'','tiny',13)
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
    $('undo').disabled=!can||!(t.coedit?act.canSharedUndo(t,false):undoDepth(t.cm))
    $('redo').disabled=!can||!(t.coedit?act.canSharedUndo(t,true):redoDepth(t.cm))
    $('save').classList.toggle('dirty',!!count)
    $('sync').classList.toggle('dirty',!!count)
    $('sync').replaceChildren(el('b'),span(count?count+tr(' 个未保存',' unsaved'):demo?tr('浏览器草稿','Browser draft'):tr('已保存','Saved')))
    $('language').textContent=t&&t.cm?[(t.editable?'':tr('只读  ','Read only  '))+(ext(t.path)==='bid'?'Bid':ext(t.path).toUpperCase()),'UTF-8',t.eol].join('   '):names[t?.kind]||''
    for(const [i,node] of [...$('tabs').children].entries())node.classList.toggle('dirty',!!dirty(S.tabs[i]))
}
async function close(t=S.tab,force=false) {
    if(!t||!S.tabs.includes(t))return true
    if(t.kind==='player'&&!force){act.stop();return true}
    if(dirty(t)&&!force){
        const choice=await panel(tr('关闭 ','Close ')+base(t.path),el('p','dialog-text',tr('保存尚未写入的更改？','Save your changes?')),
            [['',tr('取消','Cancel')],['discard',tr('放弃','Discard'),'solid danger'],['save',tr('保存','Save'),'primary']])
        if(!choice||choice==='save'&&!(await act.save(false,t)))return false
    }
    if(!S.tabs.includes(t))return true
    if(t.editable)discard(t)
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
        if(S.playing&&mode==='split'&&['logic','behavior','abilities'].includes(S.tab?.kind)&&S.tab.mode==='visual'){
            S.layout.logicSplit=S.layout.logicSplit===false
            activate(S.tab)
        }else if(S.playing&&mode==='split'&&S.tab?.kind==='script'){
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
