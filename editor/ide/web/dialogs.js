import {tr,$,el,btn,icon,span,input,guard,clamp} from './core.js'

const popup=$('popup'), modal=$('modal')
let menuWidth,menuHeight
export function closeMenu(){popup.hidden=true;popup.replaceChildren()}
export function menu(target,items) {
    closeMenu()
    menuWidth=innerWidth;menuHeight=innerHeight
    popup.hidden=false
    popup.setAttribute('role','menu')
    for(const entry of items.filter(x=>x!==false&&x!==undefined)) {
        if(!entry){popup.append(el('hr'));continue}
        if(typeof entry==='string'){popup.append(span(entry,'menu-heading'));continue}
        const [glyph,title,run,shortcut,style]=entry
        const item=btn(glyph,title,()=>{closeMenu();return run()},title,'menu-item '+(style||''),15)
        item.setAttribute('role','menuitem')
        if(shortcut)item.append(el('kbd','',shortcut))
        item.disabled=!run
        popup.append(item)
    }
    const r=target.getBoundingClientRect?.()
    const x=r?r.left:target.clientX,y=r?r.bottom+5:target.clientY
    popup.style.left=clamp(x,6,innerWidth-6-popup.offsetWidth)+'px'
    const top=(r&&y+popup.offsetHeight>innerHeight&&r.top>popup.offsetHeight)?r.top-popup.offsetHeight-5:y
    popup.style.top=clamp(top,6,innerHeight-6-popup.offsetHeight)+'px'
    popup.querySelector('button:enabled')?.focus({preventScroll:true})
}
document.addEventListener('pointerdown',e=>{if(!popup.hidden&&!popup.contains(e.target))closeMenu()},true)
/** A queued resize can fire after a click has already laid out the menu
 * at the new dimensions. Close only a menu anchored to the old viewport. */
window.addEventListener('resize',()=>{
    if(menuWidth!==innerWidth||menuHeight!==innerHeight)closeMenu()
})
popup.onkeydown=e=>{
    if(e.key==='Escape'){e.stopPropagation();closeMenu();return}
    if(!['ArrowDown','ArrowUp','Tab'].includes(e.key))return
    e.preventDefault()
    const options=[...popup.querySelectorAll('button:enabled')]
    const i=options.indexOf(document.activeElement)
    options[(i+(e.key==='ArrowUp'||e.shiftKey?-1:1)+options.length)%options.length]?.focus()
}
/** close is queued by the browser. A second dialog may already be open by
 * then. Resolve the previous owner before reusing the element or its value. */
let pendingClose
function settle(){
    if(modal.open||!pendingClose)return
    const resolve=pendingClose
    pendingClose=null
    resolve(modal.returnValue||'')
}
modal.addEventListener('close',settle)
export function panel(title,body,buttons=[],cls='',closeLabel=tr('关闭','Close')) {
    closeMenu()
    if(modal.open)modal.close('')
    settle()
    const head=el('div','modal-header row')
    head.append(el('h2','fill',title),btn('X',closeLabel,()=>modal.close('')))
    const foot=el('div','modal-actions row')
    for(const [key,label,style='solid',glyph] of buttons) {
        const node=btn(glyph,label,()=>modal.close(key),label,style)
        node.dataset.answer=key
        foot.append(node)
    }
    foot.hidden=buttons.length===0
    modal.className=cls;modal.returnValue=''
    modal.replaceChildren(head,body,foot)
    modal.setAttribute('aria-label',title)
    modal.showModal()
    return new Promise(resolve=>{pendingClose=resolve})
}
modal.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&!e.isComposing){e.preventDefault();e.stopPropagation();modal.close('')}
})
modal.onclick=e=>{
    if(e.target!==modal)return
    const r=modal.getBoundingClientRect()
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)modal.close('')
}
export function confirm(title,detail,label=tr('确定','OK'),danger=false,cancel=tr('取消','Cancel')) {
    return panel(title,el('p','dialog-text',detail),[['',cancel],['yes',label,danger?'solid danger':'primary']])
        .then(key=>key==='yes')
}
export async function ask(title,value='',help='',action=tr('确定','OK'),selection,cancel=tr('取消','Cancel')) {
    const body=el('div','stack')
    const field=input(title,value)
    field.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();modal.close('yes')}}
    body.append(field)
    if(help)body.append(span(help,'small muted'))
    const answer=panel(title,body,[['',cancel],['yes',action,'primary']])
    field.focus()
    if(selection)field.setSelectionRange(...selection)
    else field.select()
    return (await answer)==='yes'?field.value.trim():null
}
export function chooser(title,collect,placeholder,value='') {
    const body=el('div','stack')
    const field=input(placeholder,value,'search'),list=el('div','scroller palette')
    body.append(field,list)
    let index=0,rows=[]
    function select(i) {
        index=i
        for(let k=0;k<rows.length;k++)list.children[k].classList.toggle('chosen',i===k)
        list.children[i]?.scrollIntoView({block:'nearest'})
    }
    function choose(row=rows[index]) {
        if(!row)return
        modal.close('')
        guard(row.run)()
    }
    function update() {
        rows=collect(field.value.trim()).slice(0,150)
        index=0;list.replaceChildren()
        if(!rows.length)list.append(span(tr('没有匹配项','No matches'),'none muted'))
        rows.forEach((item,i)=>{
            const row=el('button','choice')
            row.append(item.node||icon(item.icon||'File'),span(item.label,'truncate'))
            if(item.detail)row.append(span(item.detail,'truncate small muted'))
            if(item.key)row.append(el('kbd','',item.key))
            row.onclick=()=>choose(item)
            row.onpointermove=()=>{if(i!==index)select(i)}
            list.append(row)
        })
        select(0)
    }
    field.oninput=update
    field.onkeydown=e=>{
        if(e.isComposing)return
        if(e.key==='Enter'){e.preventDefault();choose()}
        else if(['ArrowDown','ArrowUp'].includes(e.key)){
            e.preventDefault();select((index+(e.key==='ArrowDown'?1:-1)+rows.length)%Math.max(1,rows.length))
        }
    }
    panel(title,body,[],'picker')
    field.focus();update()
    return field
}
