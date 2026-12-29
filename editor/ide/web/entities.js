import {$,state as S,act,el,btn,span,icon,base,dir,file,guard,api,blank,toast,phone,tabFor,textOf,demo,log,ext} from './core.js'
import {pick,many} from './selection.js'
import {batchMenu,copyBranches,removeBranches,canUnwrap,ungroup,chooseOwner} from './batch.js'
import {treeDrop} from './author.js'
import {linked} from './structure.js'
import {entities} from './explorer.js'
import {menu,ask,confirm,panel} from './dialogs.js'
import {object,entity} from './scene.js'

const types={box:'立方体',bevel:'倒角盒',sphere:'球体',plane:'平面',cylinder:'圆柱体',ring:'圆环',
    torus:'圆环体',point:'点光源',rect:'区域光',material:'材质',group:'空对象'}
const valid=async(title,value)=>{
    const name=await ask(title,value,'使用英文字母、数字、下划线，以字母或下划线开头。')
    if(!name)return
    if(!/^[A-Za-z_][A-Za-z0-9_]{0,95}$/.test(name))throw Error('无效的名称')
    return name
}
function next(value) {
    let n=1
    while(entity(value+n))n++
    return value+n
}
function parent() {
    return S.selected&&entity(S.selected)?.values?.type==='group'?S.selected:'Game'
}
async function add(kind,owner=parent()) {
    const name=await valid('添加'+types[kind],next(kind[0].toUpperCase()+kind.slice(1)))
    if(name)await act.patch([{op:'add',entity:owner,name,kind}],name)
}
export async function copyEntity(name) {
    if(many())return copyBranches()
    const id=await valid('复制实体',next(name.replace(/\d+$/,'')))
    if(id&&S.scene.nodes.some(n=>n.parent===name))return copyBranches([name],id)
    if(id)await act.patch([{op:'copy',entity:name,name:id}],id)
}
export async function removeEntity(name) {
    if(many())return removeBranches()
    if(name==='Game'||!entity(name))return
    if(await confirm('删除实体','从当前关卡草稿中移除 '+name+' 及其子实体？','移除',true))
        await act.patch([{op:'remove',entity:name}],entity(name).parent)
}
export async function instantiate(item,owner=parent()) {
    const name=await valid('实例化 '+item.name,next(item.name))
    if(name)await act.patch([{op:'instantiate',entity:owner,prefab:item.name,version:item.version,name}],name)
}
export function entityMenu(anchor,owner=parent()) {
    if(!S.scene||S.tab?.path!==S.scene.path)return act.sceneMenu(anchor)
    const prefabs=S.scene.prefabs.items
    menu(anchor,['添加到 '+owner,['Box','从项目添加模型…',()=>act.pickModel(owner)],null,...Object.entries(types).map(([kind,title])=>[entities[kind]||'Box',title,()=>add(kind,owner)]),
        prefabs.length?'预制体':false,...prefabs.map(p=>['Boxes',p.name,()=>instantiate(p,owner)])])
}
export async function publish(name) {
    if(demo)return act.localNotice()
    const key=await valid('发布为预制体',name)
    if(!key)return
    const old=S.scene.prefabs.items.find(i=>i.name===key)
    if(old&&!await confirm('更新 '+key,'将发布新版本，旧版可从关联实例还原。','发布'))return
    const t=tabFor(S.scene.path)
    if(!await act.flushScene([t])||S.tab!==t||!entity(name))return
    S.scene.prefabs=await api('publish',{path:t.path,text:textOf(t),prefab:{entity:name,prefab:key,version:old?.version||''}})
    await act.refresh()
    act.drawInspector();act.refreshTree();toast('已发布 prefabs/'+key+'.tnpf')
}
function sourceLine(name) {
    const view=S.scene,node=entity(name)
    const prefix=Array.from(view.text).slice(0,node.start).join('')
    return act.goto(view.path,prefix.split('\n').length,1)
}
export function nodeMenu(anchor,name) {
    if(many())return batchMenu(anchor)
    const locked=name==='Game',structural=!locked&&!linked(S.scene,name)
    menu(anchor,[['Scan','定位视角',()=>$('focus').click()],['CodeXml','跳到源码',()=>sourceLine(name)],
        ['Plus','添加子实体',()=>entityMenu(anchor,name)],!locked&&null,
        ['plane','cube','box'].includes(entity(name)?.values?.type)&&['Route','以此为地面生成导航…',()=>act.bakeNavigation(name)],
        structural&&['Pencil','重命名实体',()=>act.renameEntity(name),'F2'],
        structural&&['ListTree','更改父实体…',()=>act.chooseParent(name)],
        structural&&['Move3d','换父级并保留世界姿态…',()=>chooseOwner([name])],
        canUnwrap(name)&&['Folders','解组',()=>ungroup(name),'Ctrl Shift G'],
        !locked&&['CopyPlus','复制实体',()=>copyEntity(name),'Ctrl D'],
        !demo&&!locked&&['Boxes','发布为预制体',()=>publish(name)],
        !locked&&['Trash2','删除实体',()=>removeEntity(name),'Del','danger']])
}
export function sceneMenu(anchor){
    const files=[...S.files.values()].filter(f=>f.kind==='scene')
    menu(anchor,['场景',...files.map(f=>['Box',f.path,()=>act.open(f.path,'visual')]),null,
        ['FilePlus','新建场景…',()=>act.newFile('scene',file('assets')?'assets':'')]])
}
export function hierarchy(list,filter,row,folded) {
    const scene=S.scene
    if(!scene){
        const level=[...S.files.values()].find(f=>f.kind==='scene')
        const empty=blank('Layers',level?'打开关卡后查看层级':'此工程暂无场景')
        empty.append(btn(level?'Box':'Plus',level?'打开场景':'创建场景',()=>level?
            act.open(level.path,'visual'):act.newFile('scene',file('assets')?'assets':''),level?base(level.path):'新建场景','solid'))
        list.append(empty)
        return
    }
    const map=new Map()
    for(const item of scene.nodes){
        if(!map.has(item.parent))map.set(item.parent,[])
        map.get(item.parent).push(item)
    }
    const q=filter.toLowerCase()
    function draw(parent,depth){
        for(const item of map.get(parent)||[]){
            const {name}=item,kind=item.values.type||'group',root=name==='Game'
            const children=map.get(name)||[],branch=!!children.length&&!q,open=!folded.has(name)
            if(!q||(name+' '+kind).toLowerCase().includes(q)){
                const linked=scene.prefabs.links.some(l=>l.entity===name)
                const mark=icon(linked?'Boxes':root?'Box':entities[kind]||'Box',15)
                mark.classList.add(linked?'kind-prefab':root?'kind-scene':kind==='material'?'material':
                    ['point','sun','rect','spot','light'].includes(kind)?'lamp':kind==='camera'?'lens':'kind-entity')
                const r=row(name,q?0:depth,branch,open,mark,scene.selection.has(name),name)
                r.classList.toggle('lead',S.selected===name)
                r.title=name+' · '+kind
                treeDrop(r,item)
                if(branch)r.append(el('small','',children.length))
                r.querySelector('.tree-arrow').onclick=e=>{
                    if(!branch)return
                    e.stopPropagation()
                    if(open)folded.add(name);else folded.delete(name)
                    act.refreshTree()
                }
                const choose=async (e,inspect)=>{
                    if(S.tab?.path!==scene.path||S.tab.mode==='source')await act.open(scene.path,'visual')
                    pick(name,e,inspect,true)
                    if(phone()&&!inspect&&!S.multiPick)act.hideDrawers()
                }
                r.onclick=guard(e=>choose(e,false))
                r.ondblclick=guard(e=>{if(!S.multiPick&&!e.shiftKey&&!e.ctrlKey&&!e.metaKey)return choose(e,true)})
                r.oncontextmenu=e=>{
                    e.preventDefault()
                    if(!scene.selection.has(name))act.select(name)
                    nodeMenu(e,name)
                }
                list.append(r)
            }
            if(q||open)draw(name,depth+1)
        }
    }
    draw('',0)
    if(!list.childElementCount)list.append(blank('Search','未找到实体'))
}
export function compass(model) {
    const unit=v=>v.map(x=>x/(Math.hypot(...v)||1))
    const cross=(a,b)=>a.map((_,i)=>a[(i+1)%3]*b[(i+2)%3]-a[(i+2)%3]*b[(i+1)%3])
    const {eye,up,target}=model.camera
    const forward=unit(target.map((x,i)=>x-eye[i])),right=unit(cross(forward,up)),vertical=cross(right,forward)
    $('triad').replaceChildren()
    ;['#ff827c','#84dda6','#79b6ff'].forEach((c,i)=>{
        const part=el('i','vector'),tag=span('')
        const angle=Math.atan2(-vertical[i],right[i])
        part.style.cssText='color:'+c+';width:'+Math.max(13,Math.hypot(vertical[i],right[i])*27)+'px;transform:rotate('+angle+'rad)'
        tag.dataset.axis='XYZ'[i];tag.style.transform='translate(-50%,-50%) rotate('+(-angle)+'rad)'
        part.append(tag);$('triad').append(part)
    })
}
