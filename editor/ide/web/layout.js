import {$,state as S,act,phone,clamp,setting,icon,emit,on,guard,debounce} from './core.js'
const body=document.body
const hidden=k=>body.classList.contains('hide-'+k)
const zen=()=>body.classList.contains('zen')
function remember(){
    if(!phone()&&!zen())setting('panels',Object.fromEntries(['left','right','dock'].map(k=>[k,!hidden(k)])))
}
function sync() {
    for(const k of ['left','right','dock'])$('toggle-'+k).setAttribute('aria-pressed',!zen()&&!hidden(k))
    for(const b of document.querySelectorAll('[data-side]'))
        b.setAttribute('aria-pressed',!hidden('left')&&b.dataset.side===S.layout.side)
    for(const b of document.querySelectorAll('[data-dock]'))
        b.setAttribute('aria-selected',!hidden('dock')&&b.dataset.dock===S.layout.dock)
    $('backdrop').hidden=!phone()||hidden('left')&&hidden('right')
    $('maximize').replaceChildren(icon(zen()?'Minimize':'Maximize',15))
    emit('layout')
}
export function hideDrawers() {
    if(!phone())return
    body.classList.add('hide-left','hide-right')
    sync()
}
export function toggle(which,show=hidden(which)) {
    body.classList.remove('zen')
    if(phone()&&show&&which!=='dock')body.classList.add('hide-'+(which==='left'?'right':'left'))
    body.classList.toggle('hide-'+which,!show)
    sync();remember()
}
export function side(name,open=true){
    S.layout.side=name
    if(open)toggle('left',true)
    act.drawSide()
    sync();setting('side',name)
}
export function dock(name,open=true){
    S.layout.dock=name
    if(open) {hideDrawers();toggle('dock',true)}
    act.drawDock()
    sync()
}
export function inspect(mode='auto',open=false) {
    S.inspecting=mode
    if(open)toggle('right',true)
    act.drawInspector()
}
function resize(which,n) {
    const g=$('workspace')
    const bounds={dock:[148,Math.max(166,g.clientHeight-244)],
        left:[180,g.clientWidth-$('right').offsetWidth-400],right:[220,g.clientWidth-$('left').offsetWidth-400],
        split:[22,78]}
    const [lo,hi]=bounds[which]
    const value=clamp(n,lo,Math.max(lo,hi))
    S.layout[which+'Size']=value
    body.style.setProperty('--'+which,value+(which==='split'?'%':'px'))
}
function resizable(bar,which) {
    bar.onpointerdown=e=>{
        if(e.button!==0)return
        e.preventDefault()
        bar.classList.add('dragging');bar.setPointerCapture(e.pointerId)
        const rect=$(which==='split'?'stage':'workspace').getBoundingClientRect()
        const vertical=which==='dock'||which==='split'&&getComputedStyle($('stage')).flexDirection==='column'
        bar.onpointermove=m=>{
            const position=which==='left'?m.clientX-rect.left-$('rail').offsetWidth:which==='right'?
                rect.right-m.clientX:which==='dock'?rect.bottom-m.clientY:100*(vertical?
                (m.clientY-rect.top)/rect.height:(m.clientX-rect.left)/rect.width)
            resize(which,position)
        }
        bar.onlostpointercapture=()=>{
            bar.onpointermove=null;bar.classList.remove('dragging');setting('size-'+which,S.layout[which+'Size'])
        }
    }
    bar.ondblclick=()=>{setting('size-'+which,null);body.style.removeProperty('--'+which)}
}
function defaults() {
    const small=phone(), prefs=setting('panels')||{}
    for(const k of ['left','right','dock'])body.classList.toggle('hide-'+k,small||prefs[k]===false)
    for(const k of ['right','left','dock','split']){
        const n=setting('size-'+k)
        if(n&&!small)resize(k,n)
        else body.style.removeProperty('--'+k)
    }
    sync()
}
export function layout() {
    Object.assign(act,{toggle,side,dock,inspect,hideDrawers,updateLayout:sync})
    defaults()
    for(const b of document.querySelectorAll('[data-side]')){
        const name=b.dataset.side
        b.onclick=()=>{if(!hidden('left')&&name===S.layout.side)toggle('left',false);else side(name)}
    }
    for(const b of document.querySelectorAll('[data-dock]'))b.onclick=()=>dock(b.dataset.dock)
    for(const k of ['left','right','dock'])$('toggle-'+k).onclick=()=>toggle(k)
    for(const b of document.querySelectorAll('[data-resize]'))resizable(b,b.dataset.resize)
    resizable($('divider'),'split')
    $('backdrop').onclick=hideDrawers
    $('dock-close').onclick=()=>toggle('dock',false)
    let before
    $('dock-max').onclick=()=>{
        const expanded=!!before
        if(expanded)resize('dock',before)
        else {before=$('dock').offsetHeight;resize('dock',$('workspace').offsetHeight*.6)}
        if(expanded)before=null
        $('dock-max').replaceChildren(icon(expanded?'ChevronUp':'ChevronDown'))
    }
    $('maximize').onclick=()=>{body.classList.toggle('zen');sync()}
    matchMedia('(max-width:900px)').addEventListener('change',defaults)
    addEventListener('resize',debounce(()=>{
        if(!phone()&&!zen())for(const k of ['left','right','dock'])if(!hidden(k)&&S.layout[k+'Size'])resize(k,S.layout[k+'Size'])
        sync()
    }))
    $('issues-button').onclick=()=>dock('problems')
    $('sync').onclick=guard(()=>act.save(true))
    $('engine').onclick=()=>side('library')
    $('right-mode').onclick=()=>act.inspectorMenu()
    on('layout',()=>requestAnimationFrame(()=>act.resize?.()))
}
