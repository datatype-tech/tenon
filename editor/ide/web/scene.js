import {state as S,act,$,api,demo,file,base,dir,ext,el,btn,span,icon,emit,guard,toast,log,on,debounce,
    textOf,clamp,tabFor,phone,blob,download} from './core.js'
import {replace} from './editor.js'
import {axes} from './axes.js'
import {setupCamera} from './camera.js'
import {sceneActions} from './changes.js'

let revision=0,tool,resizeObserver,applying=false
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
    if(view.blob){
        if(view.pixels?.length!==cols*rows)throw Error('拾取图大小不匹配')
        return
    }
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
    tool.visible(S.layout.tool==='move')
}
function size() {
    const target=$('viewport'),frame=$('frame'),model=S.scene?.model
    if(!target.clientWidth||!model)return
    const ratio=model.width/model.height
    const width=Math.min(target.clientWidth,target.clientHeight*ratio)
    frame.style.width=width+'px';frame.style.height=width/ratio+'px'
}
function show(view,t,selected) {
    if(S.scene!==view&&S.scene?.photo?.startsWith('blob:'))URL.revokeObjectURL(S.scene.photo)
    if(!view.photo&&view.blob){view.photo=URL.createObjectURL(view.blob);delete view.blob}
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
    $('coords').textContent=view.snapshot?'原始光追快照  ·  修改后重新渲染':'单击选取  ·  Alt 拖动环绕'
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
    const background=tab!==S.tab||tab.mode==='source'
    if(background&&!request.changes)return false
    if(!background)refresh.cancel()
    const text=textOf(tab),id=background?0:++revision
    const match=S.scene?.path===tab.path
    if(match&&!S.scene.stale&&S.scene.input===text&&!Object.keys(request).length){
        progress('');show(S.scene,tab,selected);return true
    }
    if(!background&&!match){$('frame').hidden=true;tool?.reset()}
    const camera=Object.hasOwn(request,'camera')?request.camera:match?S.scene.camera:null
    const data={path:tab.path,text,width:S.settings.preview,...request}
    const proposing=typeof request.candidate==='string'
    if(proposing){data.text=request.candidate;delete data.candidate}
    if(demo&&Object.keys(request).length)data.force=true
    if(camera)data.camera=camera;else delete data.camera
    if(background)data.outline=true
    else progress(request.photo?'正在光追采样…':'正在更新光追预览…')
    try {
        const view=await api('scene',data)
        if(textOf(tab)!==text||!S.tabs.includes(tab))return false
        if(proposing&&(id!==revision||S.tab!==tab))return false
        if(proposing)await prepare(view)
        if(proposing&&(id!==revision||S.tab!==tab||textOf(tab)!==text))return false
        if((request.changes||proposing)&&text!==view.text){
            applying=true
            try {replace(tab,view.text)}finally{applying=false}
        }
        if(background||id!==revision||S.tab!==tab){
            if(request.changes)refresh(tab)
            return true
        }
        if(!proposing)await prepare(view)
        if(id!==revision||S.tab!==tab)return true
        view.camera=camera;view.input=textOf(tab)
        if(match)view.selected=S.selected
        progress('');act.issues(tab.path,[]);show(view,tab,selected)
        return true
    }catch(error){
        if(!S.tabs.includes(tab)||textOf(tab)!==text||(!request.changes&&id!==revision))return false
        if(proposing){
            progress('');log(error.message,'error','TML');toast('未应用 · '+error.message,'error')
            act.drawInspector()
            return false
        }
        if(!background&&S.tab===tab)progress('预览未更新 · 查看问题',true)
        const line=+(error.message.match(/(?:line |:)(\d+)[:\s]/)?.[1]||1)
        act.issues(tab.path,[{path:tab.path,line,column:1,severity:'error',message:error.message,source:'TML'}])
        log(error.message,'error','TML')
        if(request.changes)toast(error.message,'error')
        return false
    }
}
const refresh=debounce(guard(t=>{if(t===S.tab&&t.mode!=='source')return ensureScene(t)}),660)
export function scene() {
    sceneActions()
    Object.assign(act,{select,ensureScene})
    resizeObserver=new ResizeObserver(size)
    resizeObserver.observe($('viewport'))
    $('render-progress').onclick=()=>act.dock('problems')
    on('saved',tabs=>{
        if(S.scene&&tabs.some(t=>t.path.startsWith('assets/')&&t.kind!=='scene'))S.scene.stale=true
    })
    on('change',t=>{if(!applying&&t.kind==='scene')refresh(t)})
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
