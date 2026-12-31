import {tr,$,state as S,act,phone,stem,base,dir,file,toast,log,tabFor,textOf,dirty,typeOf} from './core.js'
import {ask,chooser,confirm} from './dialogs.js'
import {many} from './selection.js'
import {moveSelection} from './batch.js'
import {propose} from './changes.js'
import {instance,rename,reparent,node,linked} from './structure.js'
import {applyResource,dropTarget} from './bindings.js'

const model=f=>f?.path.startsWith('assets/')&&/\.(glb|gltf)$/.test(f.path)
const paged=f=>f?.path.startsWith('assets/')&&f.kind!=='dir'&&f.path.endsWith('.tvg')
const mesh=f=>model(f)||paged(f)
const target=()=>S.selected&&S.scene?.nodes.find(n=>n.name===S.selected)?.values.type==='group'?S.selected:'Game'
async function edit(path=S.scene?.path){
    if(!path)throw Error(tr('请先打开关卡','Open a level first'))
    const t=tabFor(path)
    if(!t||S.tab!==t||t.mode==='source')await act.open(path,'visual')
    if(S.tab?.path!==path)return false
    if(S.scene?.path!==path||S.scene.input!==textOf(S.tab)||S.scene.stale){
        if(!await act.ensureScene(S.tab))return false
    }
    return true
}
function next(path){
    let name=stem(path).replace(/\.terrain$/,'').replace(/[^a-zA-Z0-9_]+/g,'_').slice(0,84)
    if(!name||/^_+$/.test(name))name='Model'
    if(/^\d/.test(name))name='Mesh_'+name
    const known=new Set(S.scene.nodes.map(n=>n.name))
    if(!known.has(name))return name
    for(let i=2;i<100000;i++)if(!known.has(name+i))return name+i
    throw Error(tr('场景中实体过多','Too many entities in this scene'))
}
async function addModel(path,owner=target(),pos,shot,budget) {
    const kind=typeOf(file(path)),terrain=kind==='terrain'
    if(paged(file(path)))budget??=tabFor(path)?.pageConfig
    if(!terrain&&kind!=='effect'&&!mesh(file(path)))throw Error(tr('请选择 assets 下的模型、粒子系统或地形','Choose a model, particle system or terrain under assets'))
    if(terrain||kind==='effect'){
        const name=terrain?tr('地形','Terrain'):tr('特效','FX')
        const tab=tabFor(path)
        if(tab?.conflict)throw Error(tr('请先解决','Resolve the ')+name+tr('文件冲突',' file conflict first'))
        if(dirty(tab)&&(!await confirm(tr('保存','Save')+name,tr('关卡引用已保存的','The level uses the saved ')+name+tr('资源。',' asset.'),tr('保存并放置','Save and place'))||
            !await act.save(false,tab)||dirty(tab)))return
    }
    if(shot)shot={clip:shot.clip,time:shot.time}
    if(!await edit())return
    const name=next(path)
    if(!pos&&owner==='Game'&&!terrain)pos=S.scene.model.camera.target.map(n=>Number(n.toFixed(4)))
    if(await propose(view=>instance(view,owner,name,path,pos,shot,budget),name)){
        act.findEntity(name)
        if(phone())act.hideDrawers()
        toast(tr('已添加 ','Added ')+name+tr(' · 按 W 调整位置',' · W to move'))
    }
}
function pickModel(owner) {
    chooser(tr('添加模型到 ','Add model to ')+owner,q=>[...S.files.values()].filter(f=>mesh(f)&&f.path.toLowerCase().includes(q.toLowerCase()))
        .map(f=>({label:base(f.path),detail:dir(f.path),icon:'Box',run:()=>addModel(f.path,owner)})),tr('搜索 glTF、GLB 或 TVG','Find glTF, GLB or TVG'))
}
export async function renameEntity(name){
    if(!await edit())return
    node(S.scene,name,true)
    const hint=tr('关卡内的材质和 $实体引用会同步更新，Bid 脚本里的名称需要单独修改。','Material and $entity references in the level update together. Rename references in Bid scripts separately.')
    const value=await ask(tr('重命名实体','Rename entity'),name,hint,tr('重命名','Rename'))
    if(value&&value!==name&&await propose(view=>rename(view,name,value),value)){
        log(tr('已重命名 ','Renamed ')+name+' → '+value+'。'+hint,'info','TML')
    }
}
export async function moveEntity(name,owner) {
    if(!await edit())return
    if(await propose(view=>reparent(view,name,owner),name))toast(tr('父实体 · ','Parent · ')+owner+tr('，已保留局部变换',', local transform preserved'))
}
export function chooseParent(name){
    const item=node(S.scene,name,true)
    chooser(tr('更改父实体 · 保留局部变换','Change parent · Keep local transform'),q=>S.scene.nodes.filter(n=>n.name!==item.parent&&
        (n.start<item.start||n.end>item.end)&&!linked(S.scene,n.name)&&n.values.type!=='material'&&
        n.name.toLowerCase().includes(q.toLowerCase())).map(n=>({label:n.name,detail:n.values.type||tr('根实体','Root'),
            icon:'Box',run:()=>moveEntity(name,n.name)})),tr('输入目标实体名称','Enter the target entity name'))
}
/** Unproject to the plane through the orbit target, also for orthographic cameras. */
function position(e){
    const {eye,target,up,fov,orthoHeight}=S.scene.model.camera
    const rect=$('frame').getBoundingClientRect()
    const unit=v=>v.map(n=>n/Math.hypot(...v))
    const cross=(a,b)=>a.map((_,i)=>a[(i+1)%3]*b[(i+2)%3]-a[(i+2)%3]*b[(i+1)%3])
    const d=target.map((n,i)=>n-eye[i]),f=unit(d),r=unit(cross(f,up)),u=cross(r,f)
    const dx=e.clientX-rect.left-rect.width/2,dy=rect.top+rect.height/2-e.clientY
    const scale=(orthoHeight>0?orthoHeight:2*Math.hypot(...d)*Math.tan(fov*Math.PI/360))/rect.height
    const pos=target.map((n,i)=>Number((n+scale*(dx*r[i]+dy*u[i])).toFixed(4)))
    return pos.every(Number.isFinite)?pos:[0,0,0]
}
export function treeDrop(row,item){
    const mime='application/x-tenon-entity'
    if(item.name!=='Game'&&!linked(S.scene,item.name)){
        row.draggable=true
        row.ondragstart=e=>{
            e.dataTransfer.effectAllowed='move'
            e.dataTransfer.setData(mime,JSON.stringify([S.scene.path,item.name]))
        }
    }
    dropTarget(row,(f,e)=>{
        if(!f){
            const [origin,name]=JSON.parse(e.dataTransfer.getData(mime))
            if(origin!==S.scene.path)throw Error(tr('仅支持同一关卡内调整层级','Move entities within the same level'))
            if(many()&&S.scene.selection.has(name))return moveSelection(item.name)
            if(e.shiftKey)return moveSelection(item.name,[name])
            return moveEntity(name,item.name)
        }
        if((mesh(f)||['effect','terrain'].includes(typeOf(f)))&&item.values.type!=='material')return addModel(f.path,item.name)
        return applyResource(f,item.name,e)
    },mime)
}
export function author(){
    Object.assign(act,{model,paged,addModel,addEffect:addModel,addTerrain:addModel,pickModel,renameEntity,chooseParent,moveEntity})
    dropTarget($('viewport'),(f,e)=>{
        if(mesh(f)||['effect','terrain'].includes(typeOf(f)))return addModel(f.path,'Game',position(e))
        if(f.kind==='scene')return act.open(f.path,'visual')
        return applyResource(f,S.selected,e)
    })
}
