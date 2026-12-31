import {tr,$,state as S,act,el,btn,span,icon,base,dir,file,guard,api,blank,toast,phone,tabFor,textOf,demo,log,ext} from './core.js'
import {pick,many} from './selection.js'
import {batchMenu,copyBranches,removeBranches,canUnwrap,ungroup,chooseOwner} from './batch.js'
import {treeDrop} from './author.js'
import {linked} from './structure.js'
import {entities} from './explorer.js'
import {menu,ask,confirm,panel} from './dialogs.js'
import {object,entity} from './scene.js'

const types={box:tr('立方体','Cube'),bevel:tr('倒角盒','Beveled box'),sphere:tr('球体','Sphere'),plane:tr('平面','Plane'),cylinder:tr('圆柱体','Cylinder'),ring:tr('圆环','Ring'),
    torus:tr('圆环体','Torus'),point:tr('点光源','Point light'),rect:tr('区域光','Area light'),material:tr('材质','Material'),group:tr('空对象','Empty object')}
const valid=async(title,value)=>{
    const name=await ask(title,value,tr('使用英文字母、数字、下划线，以字母或下划线开头。','Use letters, digits and underscores. Start with a letter or underscore.'))
    if(!name)return
    if(!/^[A-Za-z_][A-Za-z0-9_]{0,95}$/.test(name))throw Error(tr('无效的名称','Invalid name'))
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
    const name=await valid(tr('添加','Add ')+types[kind],next(kind[0].toUpperCase()+kind.slice(1)))
    if(name)await act.patch([{op:'add',entity:owner,name,kind}],name)
}
export async function copyEntity(name) {
    if(many())return copyBranches()
    const id=await valid(tr('复制实体','Duplicate entity'),next(name.replace(/\d+$/,'')))
    if(id&&S.scene.nodes.some(n=>n.parent===name))return copyBranches([name],id)
    if(id)await act.patch([{op:'copy',entity:name,name:id}],id)
}
export async function removeEntity(name) {
    if(many())return removeBranches()
    if(name==='Game'||!entity(name))return
    if(await confirm(tr('删除实体','Delete entity'),tr('从当前关卡草稿中移除 ','Remove ')+name+tr(' 及其子实体？',' and its children from the level draft?'),tr('移除','Remove'),true))
        await act.patch([{op:'remove',entity:name}],entity(name).parent)
}
export async function instantiate(item,owner=parent()) {
    const name=await valid(tr('实例化 ','Instantiate ')+item.name,next(item.name))
    if(name)await act.patch([{op:'instantiate',entity:owner,prefab:item.name,version:item.version,name}],name)
}
export function entityMenu(anchor,owner=parent()) {
    if(!S.scene||S.tab?.path!==S.scene.path)return act.sceneMenu(anchor)
    const prefabs=S.scene.prefabs.items
    menu(anchor,[tr('添加到 ','Add to ')+owner,['Box',tr('从项目添加模型…','Add project model…'),()=>act.pickModel(owner)],null,...Object.entries(types).map(([kind,title])=>[entities[kind]||'Box',title,()=>add(kind,owner)]),
        prefabs.length?tr('预制体','Prefab'):false,...prefabs.map(p=>['Boxes',p.name,()=>instantiate(p,owner)])])
}
export async function publish(name) {
    if(demo)return act.localNotice()
    const key=await valid(tr('发布为预制体','Publish as prefab'),name)
    if(!key)return
    const old=S.scene.prefabs.items.find(i=>i.name===key)
    if(old&&!await confirm(tr('更新 ','Update ')+key,tr('将发布新版本，旧版可从关联实例还原。','Publish a new version. Linked instances can restore previous versions.'),tr('发布','Publish')))return
    const t=tabFor(S.scene.path)
    if(!await act.flushScene([t])||S.tab!==t||!entity(name))return
    S.scene.prefabs=await api('publish',{path:t.path,text:textOf(t),prefab:{entity:name,prefab:key,version:old?.version||''}})
    await act.refresh()
    act.drawInspector();act.refreshTree();toast(tr('已发布 prefabs/','Published prefabs/')+key+'.tnpf')
}
function sourceLine(name) {
    const view=S.scene,node=entity(name)
    const prefix=Array.from(view.text).slice(0,node.start).join('')
    return act.goto(view.path,prefix.split('\n').length,1)
}
export function nodeMenu(anchor,name) {
    if(many())return batchMenu(anchor)
    const locked=name==='Game',structural=!locked&&!linked(S.scene,name)
    menu(anchor,[['Scan',tr('定位视角','Frame selection'),()=>$('focus').click()],['CodeXml',tr('跳到源码','Go to code'),()=>sourceLine(name)],
        ['Plus',tr('添加子实体','Add child entity'),()=>entityMenu(anchor,name)],!locked&&null,
        ['plane','cube','box','terrain'].includes(entity(name)?.values?.type)&&['Route',tr('以此为地面生成导航…','Build navigation on this surface…'),()=>act.bakeNavigation(name)],
        structural&&['Pencil',tr('重命名实体','Rename entity'),()=>act.renameEntity(name),'F2'],
        structural&&['ListTree',tr('更改父实体…','Change parent…'),()=>act.chooseParent(name)],
        structural&&['Move3d',tr('换父级并保留世界姿态…','Reparent and keep world transform…'),()=>chooseOwner([name])],
        canUnwrap(name)&&['Folders',tr('解组','Ungroup'),()=>ungroup(name),'Ctrl Shift G'],
        !locked&&['CopyPlus',tr('复制实体','Duplicate entity'),()=>copyEntity(name),'Ctrl D'],
        !demo&&!locked&&['Boxes',tr('发布为预制体','Publish as prefab'),()=>publish(name)],
        !locked&&['Trash2',tr('删除实体','Delete entity'),()=>removeEntity(name),'Del','danger']])
}
export function sceneMenu(anchor){
    const files=[...S.files.values()].filter(f=>f.kind==='scene')
    menu(anchor,[tr('场景','Scene'),...files.map(f=>['Box',f.path,()=>act.open(f.path,'visual')]),null,
        ['FilePlus',tr('新建场景…','New scene…'),()=>act.newFile('scene',file('assets')?'assets':'')]])
}
export function hierarchy(list,filter,row,folded) {
    const scene=S.scene
    if(!scene){
        const level=[...S.files.values()].find(f=>f.kind==='scene')
        const empty=blank('Layers',level?tr('打开关卡后查看层级','Open a level to see its hierarchy'):tr('此工程暂无场景','No scenes in this project'))
        empty.append(btn(level?'Box':'Plus',level?tr('打开场景','Open scene'):tr('创建场景','Create scene'),()=>level?
            act.open(level.path,'visual'):act.newFile('scene',file('assets')?'assets':''),level?base(level.path):tr('新建场景','New scene'),'solid'))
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
    if(!list.childElementCount)list.append(blank('Search',tr('未找到实体','No entities found')))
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
