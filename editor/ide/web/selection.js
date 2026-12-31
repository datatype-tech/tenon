/** Store an ordered set of independent roots. Selecting a parent and a child
 * must never apply a gizmo delta twice to the same geometry. */
import {tr,$,act,state as S,tabFor,toast,phone,el,clamp,on} from './core.js'

export const selected=(view=S.scene)=>Array.from(view?.selection||[])
export const many=()=>S.scene?.selection?.size>1
const limit=64
function contains(a,b){return a.start<=b.start&&b.end<=a.end}

export function normalize(view,ids){
    const entries=view.entries
    let roots=[]
    for(const id of ids){
        const n=entries.get(id)
        if(!n)continue
        roots=roots.filter(prev=>!contains(n,prev)&&!contains(prev,n))
        roots.push(n)
    }
    return roots.map(n=>n.name)
}
function interval(view,anchor,name){
    if(S.layout.side!=='hierarchy')return
    const rows=[...$('side-tree').querySelectorAll('.tree-row')].map(r=>r.dataset.id)
    const a=rows.indexOf(anchor),b=rows.indexOf(name)
    if(a<0||b<0)return
    const names=[]
    let branch
    for(const id of rows.slice(Math.min(a,b),Math.max(a,b)+1)){
        const n=view.entries.get(id)
        if(!n||id==='Game'||branch&&contains(branch,n))continue
        names.push(id)
        branch=n
    }
    return b<a?names.reverse():names
}
export function pick(name,e={},inspect=false,tree=false){
    const view=S.scene
    if(!view?.entries.has(name))return
    const toggle=e.ctrlKey||e.metaKey||S.multiPick
    const range=tree&&e.shiftKey&&interval(view,view.anchor||S.selected,name)
    let names=selected().filter(n=>n!=='Game')
    if(name==='Game')names=[]
    else if(range)names=normalize(view,[...(toggle?names:[]),...range])
    else if(toggle||e.shiftKey)names=names.includes(name)?names.filter(n=>n!==name):normalize(view,[...names,name])
    else names=[name]
    if(names.length>limit)return toast(tr('一次最多编辑 ','Edit up to ')+limit+tr(' 个实体，请缩小范围',' entities at once. Narrow the selection'),'error')
    const anchor=range?view.anchor||S.selected:name
    act.select(names.length?names:['Game'],inspect)
    view.anchor=anchor
}
export function remember(view,names){
    view.selection=new Set(names)
    view.selected=S.selected=view.anchor=names.at(-1)
    const tab=tabFor(view.path)
    if(tab)tab.picks=names
}
export function togglePick(on=!S.multiPick){
    S.multiPick=on
    $('multi-pick')?.setAttribute('aria-pressed',on)
    if(on)toast(tr('点选增减实体，再点双勾按钮完成','Tap to toggle entities. Tap the double check to finish'))
    else if(phone())act.hideDrawers()
}
export function clearPick(){
    if(S.multiPick)togglePick(false)
    if(many())act.select(S.selected)
}
/** Includes all renderable descendants of an empty group or prefab root. */
export function highlights(view) {
    const names=new Set()
    for(const n of view.nodes){
        if(n.name==='Game')continue
        if(view.selection.has(n.name)||names.has(n.parent))names.add(n.name)
    }
    return new Set([...view.owners].filter(([,n])=>names.has(n.name)).map(([id])=>id))
}

/** A leftward drag crosses visible samples. A rightward drag contains them.
 * Test actual ray hits, so occluded entities and empty mesh bounds never match. */
export function rectangle(view,x0,y0,x1,y1){
    const {pixels,cols,rows,owners}=view
    const included=new Set(),outside=new Set(),cross=x1<x0
    const left=Math.floor(Math.min(x0,x1)),right=Math.ceil(Math.max(x0,x1))
    const top=Math.floor(Math.min(y0,y1)),bottom=Math.ceil(Math.max(y0,y1))
    for(let y=0;y<rows;y++)for(let x=0;x<cols;x++){
        const id=pixels[y*cols+x]
        if(!id)continue
        if(x>=left&&x<right&&y>=top&&y<bottom)included.add(id)
        else if(!cross)outside.add(id)
    }
    const result=new Set([...included].map(id=>owners.get(id)?.name))
    for(const id of outside)result.delete(owners.get(id)?.name)
    return view.nodes.filter(n=>result.has(n.name)&&n.name!=='Game').map(n=>n.name)
}

export function marquee(){
    const frame=$('frame'),box=el('div','marquee')
    box.hidden=true
    frame.append(box)
    let drag,ignore=false
    function cancel(){
        if(!drag)return false
        const {id}=drag
        drag=null;ignore=true;box.hidden=true
        if(frame.hasPointerCapture(id))frame.releasePointerCapture(id)
        return true
    }
    act.cancelMarquee=cancel
    on('active',cancel);on('scene',cancel)
    window.addEventListener('blur',cancel)
    frame.addEventListener('pointerdown',e=>{
        ignore=false
        if(drag||!e.isPrimary){cancel();return}
        if(!S.scene||e.button!==0||e.altKey||e.target.closest('#axes')||S.layout.tool!=='pointer')return
        const rect=frame.getBoundingClientRect()
        drag={rect,id:e.pointerId,x0:e.clientX-rect.left,y0:e.clientY-rect.top,
            add:e.ctrlKey||e.metaKey||e.shiftKey||S.multiPick}
        frame.setPointerCapture(e.pointerId)
    })
    function update(e){
        if(!drag||drag.id!==e.pointerId)return
        const {rect,x0,y0}=drag
        const x=clamp(e.clientX-rect.left,0,rect.width),y=clamp(e.clientY-rect.top,0,rect.height)
        const width=Math.abs(x-x0),height=Math.abs(y-y0)
        if(box.hidden&&Math.max(width,height)<(e.pointerType==='touch'?10:5))return
        box.hidden=false
        box.classList.toggle('crossing',x<x0)
        Object.assign(box.style,{left:Math.min(x0,x)+'px',top:Math.min(y0,y)+'px',width:width+'px',height:height+'px'})
        box.textContent=x<x0?tr('相交选择','Intersect'):tr('框内选择','Contain')
        return {x,y}
    }
    frame.addEventListener('pointermove',update)
    frame.addEventListener('pointerup',e=>{
        if(!drag||e.pointerId!==drag.id)return
        const end=update(e)
        if(!end){drag=null;return}
        const {rect,x0,y0,add}=drag
        cancel()
        const sx=S.scene.cols/rect.width,sy=S.scene.rows/rect.height
        const hits=rectangle(S.scene,x0*sx,y0*sy,end.x*sx,end.y*sy)
        if(hits.length>limit)return toast(tr('一次最多编辑 ','Edit up to ')+limit+tr(' 个实体，请缩小选框',' entities. Reduce the selection box'),'error')
        const items=normalize(S.scene,[...(add?selected():[]),...hits])
        if(items.length>limit)return toast(tr('请减少多选的实体数量','Select fewer entities'),'error')
        act.select(items.length?items:'Game')
    })
    for(const event of ['lostpointercapture','pointercancel'])frame.addEventListener(event,e=>{
        if(drag?.id===e.pointerId)cancel()
    })
    frame.addEventListener('click',e=>{if(ignore){ignore=false;e.stopImmediatePropagation()}},true)
}
