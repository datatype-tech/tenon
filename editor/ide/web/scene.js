import {state as S,act,$,api,demo,file,base,dir,ext,el,btn,span,icon,emit,guard,toast,log,on,debounce,
    textOf,clamp,tabFor,phone,blob,download} from './core.js'
import {replace} from './editor.js'
import {axes} from './axes.js'
import {setupCamera} from './camera.js'
import {menu,confirm} from './dialogs.js'

let revision=0,tool,resizeObserver,applying=false,busy,queued
export const object=name=>S.scene?.byName.get(name)
export const entity=name=>S.scene?.nodes.find(n=>n.name===name)
async function prepare(view) {
    const {model,cols,rows}=view
    view.byName=new Map(model.entities.map(n=>[n.name,n]))
    const handles=new Map(model.entities.map(n=>[n.handle,n]))
    const owners=new Map()
    for(const n of model.entities){
        if(!n.objectId)continue
        let root=n
        while(root&&root.handle>=model.declarations)root=handles.get(root.parent)
        if(root)owners.set(n.objectId,root)
    }
    view.handles=handles;view.owners=owners
    const raw=Uint8Array.from(atob(view.ids),c=>c.charCodeAt(0))
    const stream=new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate'))
    view.pixels=new Uint32Array(await new Response(stream).arrayBuffer())
    if(view.pixels.length!==cols*rows)throw Error('拾取图大小不匹配')
    view.photo='data:image/png;base64,'+view.image
    delete view.ids;delete view.image
}
function paint(view,name) {
    const {cols:w,rows:h,pixels,owners}=view
    const ids=new Set([...owners].filter(([,owner])=>owner.name===name).map(([id])=>id))
    const canvas=$('outline')
    canvas.width=w;canvas.height=h
    if(!ids.size)return
    const context=canvas.getContext('2d'),data=context.createImageData(w,h)
    const edge=Math.max(1,Math.round(w/$('frame').clientWidth))
    const n=Number.isFinite(edge)?edge:2
    const bits=new Uint32Array(data.data.buffer)
    const active=new Uint8Array(pixels.length)
    for(let i=0;i<pixels.length;i++)if(ids.has(pixels[i]))active[i]=1
    for(let i=0;i<pixels.length;i++) {
        if(active[i]){
            const border=!active[i-n]||!active[i+n]||!active[i-n*w]||!active[i+n*w]
            bits[i]=border?0xff5b9aff:0x043486ff
        }else if(active[i-1]||active[i+1]||active[i-w]||active[i+w])bits[i]=0xad315caf
    }
    context.putImageData(data,0,0)
}
export function select(name,open=false) {
    const view=S.scene
    if(!view||!view.byName.has(name))return
    S.selected=name
    view.selected=name
    paint(view,name)
    emit('select',name)
    act.inspect('auto',open)
}
export function bind(e,panel) {
    tool.reset()
    const parent=S.scene.handles.get(e.parent)
    if(parent)tool.bind(panel,parent.world)
    tool.visible(S.layout.tool==='move'&&!demo)
}
function size() {
    const target=$('viewport'),frame=$('frame'),model=S.scene?.model
    if(!target.clientWidth||!model)return
    const ratio=model.width/model.height
    const width=Math.min(target.clientWidth,target.clientHeight*ratio)
    frame.style.width=width+'px';frame.style.height=width/ratio+'px'
}
function show(view,t,selected) {
    S.scene=view
    S.scene.path=t.path
    const {model,nodes}=view
    $('photo').src=view.photo
    $('frame').hidden=false
    size()
    tool?.destroy()
    tool=axes(document,model.camera,()=>guard(act.applyFields)())
    const name=[selected,view.selected,nodes.find(n=>n.values.type==='model')?.name,
        nodes.find(n=>['sphere','cube','box','bevel'].includes(n.values.type))?.name,nodes[1]?.name,'Game']
        .find(k=>view.byName.has(k))
    select(name)
    emit('scene',view)
    $('coords').textContent=demo?'引擎渲染快照':'单击选取  ·  Alt 拖动环绕'
    act.metrics()
}
function progress(text,error=false) {
    const box=$('render-progress')
    box.hidden=!text
    box.classList.toggle('error',error)
    box.replaceChildren(icon(error?'CircleAlert':'LoaderCircle'),span(text))
}
export async function ensureScene(tab,request={},selected) {
    if(!tab||tab.kind!=='scene')return
    const text=textOf(tab),id=++revision
    const match=S.scene?.path===tab.path
    if(match&&S.scene.input===text&&!Object.keys(request).length){
        progress('');show(S.scene,tab,selected);return true
    }
    if(!match){$('frame').hidden=true;tool?.reset()}
    if(demo&&tab.path!=='assets/Atrium.tnm'){
        tab.mode='source';act.activate(tab);toast('新场景可在本机 SDK 中打开视口');return false
    }
    const camera=Object.hasOwn(request,'camera')?request.camera:match?S.scene.camera:null
    const data={path:tab.path,text,width:S.settings.preview,...request}
    if(camera)data.camera=camera;else delete data.camera
    progress(demo?'载入场景快照…':request.photo?'正在光追采样…':'正在更新光追预览…')
    try {
        const view=await api('scene',data)
        if(textOf(tab)!==text||!S.tabs.includes(tab))return false
        if(request.changes&&text!==view.text){
            applying=true
            try {replace(tab,view.text)}finally{applying=false}
        }
        if(id!==revision||S.tab!==tab)return true
        await prepare(view)
        if(id!==revision||S.tab!==tab)return true
        view.camera=camera;view.input=textOf(tab)
        if(match)view.selected=S.selected
        progress('');act.issues('TML',[]);show(view,tab,selected)
        return true
    }catch(error){
        if(id!==revision)return false
        progress('预览未更新 · 查看问题',true)
        const line=+(error.message.match(/(?:line |:)(\d+)[:\s]/)?.[1]||1)
        act.issues('TML',[{path:tab.path,line,column:1,severity:'error',message:error.message,source:'TML'}])
        log(error.message,'error','TML')
        if(request.changes)toast(error.message,'error')
        return false
    }
}
const refresh=debounce(guard(t=>{if(t===S.tab&&t.mode!=='source')return ensureScene(t)}),660)
async function patch(changes,selected) {
    if(demo)return act.localNotice()
    if(busy){toast('正在应用前一次修改');return false}
    const t=S.tab
    if(!t||t.kind!=='scene'||t.path!==S.scene?.path)return false
    if(textOf(t)!==S.scene.input)throw Error('场景源码已改变，请等待预览更新')
    refresh.cancel()
    busy=ensureScene(t,{changes,camera:null},selected)
    $('inspector').inert=true
    try{return await busy}
    finally{busy=null;$('inspector').inert=false}
}
async function flushScene() {
    if(busy)return busy
    if(S.tab?.kind==='scene'&&act.hasFields?.())return act.applyFields()
    return true
}
export function scene() {
    Object.assign(act,{select,ensureScene,patch,flushScene})
    resizeObserver=new ResizeObserver(size)
    resizeObserver.observe($('viewport'))
    $('render-progress').onclick=()=>act.dock('problems')
    on('change',t=>{if(!applying&&!demo&&t.kind==='scene')refresh(t)})
    $('frame').onclick=e=>{
        if(!S.scene||e.target.closest('#axes')||act.suppressPick())return
        const rect=$('frame').getBoundingClientRect(),{pixels,owners,cols,rows}=S.scene
        const x=clamp(Math.floor((e.clientX-rect.left)*cols/rect.width),0,cols-1)
        const y=clamp(Math.floor((e.clientY-rect.top)*rows/rect.height),0,rows-1)
        const hit=owners.get(pixels[y*cols+x])
        if(hit)select(hit.name,e.detail>1)
        else select('Game')
    }
    setupCamera(()=>tool)
}
