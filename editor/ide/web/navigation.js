/** The location stack belongs to the workspace, independent of browser history
 * and CodeMirror undo. Store offsets, never documents, images or editor states. */
import {tr,$,act,state as S,base,guard,on,file,tabFor,within,clamp,phone} from './core.js'
import {change,codeView} from './editor.js'
import {EditorView} from './vendor.js'
import {menu} from './dialogs.js'

let past=[],future=[],busy=false,wanted
const equal=(a,b)=>a&&b&&['path','mode','anchor','head','entity'].every(k=>a[k]===b[k])
const known=p=>file(p.path)||tabFor(p.path)
function append(stack,place) {
    if(!place||equal(stack.at(-1),place))return
    stack.push(place)
    if(stack.length>100)stack.shift()
}
export function locationOfTab() {
    const t=S.tab
    if(!t||t.kind==='player')return
    const place={path:t.path,mode:t.mode}
    const view=codeView()
    if(view&&!$('code').hidden){
        const {selection,doc}=view.state
        const {anchor,head}=selection.main
        Object.assign(place,{anchor,head,line:doc.lineAt(head).number})
    }
    if(t.kind==='scene'&&t.mode!=='source'&&t.path===S.scene?.path)place.entity=S.selected
    return place
}
export function record(place,sameFile=false) {
    if(busy||!place||sameFile&&equal(place,locationOfTab()))return
    future=[]
    append(past,place)
    update()
}
function name(p){
    return base(p.path)+(p.line?'  ·  '+p.line:p.entity?'  ·  '+p.entity:'')
}
function controls(tag,stack,label,key){
    const b=$(tag)
    b.disabled=busy||!stack.length
    b.title=label+' · Alt '+key+(stack.length?'\n'+name(stack.at(-1)):'')
}
function update(){
    controls('nav-back',past,tr('后退','Back'),'←')
    controls('nav-forward',future,tr('前进','Forward'),'→')
}
function select(){
    if(!wanted||wanted.path!==S.scene?.path||wanted.path!==S.tab?.path)return
    const entity=wanted.entity
    wanted=null
    if(entity&&entity!==S.selected)act.select(entity)
}
async function visit(back,depth=1){
    if(busy)return
    const src=back?past:future,dst=back?future:past
    const origin=locationOfTab()
    while(src.length&&(!known(src.at(-1))||equal(src.at(-1),origin))){
        src.pop();depth=Math.max(1,depth-1)
    }
    if(!src.length){update();return}
    depth=Math.min(depth,src.length)
    const dest=src.at(-depth),active=S.tab
    busy=true;update()
    try{
        const tab=await act.open(dest.path,dest.mode,false)
        if(!tab||S.tab!==active)return
        append(dst,origin)
        for(let i=1;i<depth;i++)append(dst,src.pop())
        src.pop()
        wanted=dest.entity?dest:null
        act.hideDrawers()
        act.activate(tab)
        if(codeView()&&dest.anchor!==undefined){
            const fit=x=>clamp(x,0,tab.cm.doc.length)
            const anchor=fit(dest.anchor),head=fit(dest.head)
            change(tab,{selection:{anchor,head},effects:EditorView.scrollIntoView(head,{y:'center'})})
            if(!phone())codeView().focus()
        }
        if(wanted)select()
    }finally{busy=false;update()}
}
function relocate({before,after}){
    for(const p of [...past,...future])if(within(p.path,before))p.path=after+p.path.slice(before.length)
    update()
}
function map({tab,changes}){
    for(const p of [...past,...future]){
        if(p.path!==tab.path||p.head===undefined)continue
        const fit=x=>changes.mapPos(Math.min(changes.length,x),1)
        p.head=fit(p.head)
        p.anchor=fit(p.anchor)
        p.line=tab.cm.doc.lineAt(p.head).number
    }
    update()
}

export function navigation(){
    act.back=()=>visit(true);act.forward=()=>visit(false)
    for(const back of [true,false]){
        const button=$(back?'nav-back':'nav-forward')
        button.onclick=guard(back?act.back:act.forward)
        button.oncontextmenu=e=>{
            e.preventDefault()
            const options=(back?past:future).slice(-12).reverse()
            if(options.length)menu(button,options.map((p,i)=>[back?'ArrowLeft':'ArrowRight',name(p),()=>visit(back,i+1)]))
        }
    }
    for(const event of ['mousedown','mouseup','auxclick'])document.addEventListener(event,e=>{
        if(![3,4].includes(e.button)||$('modal').open)return
        if(!(e.button===3?past:future).length&&event==='mousedown')return
        e.preventDefault()
        if(event==='mouseup')guard(e.button===3?act.back:act.forward)()
    },true)
    on('mapped',map);on('moved',relocate)
    on('scene',select)
    on('active',t=>{if(wanted&&wanted.path!==t?.path)wanted=null})
    on('files',()=>{past=past.filter(known);future=future.filter(known);update()})
    update()
}
