import {tr,$,state as S,act,toast,btn,el,span} from './core.js'
import {ask,confirm,chooser,menu} from './dialogs.js'
import {many,selected,clearPick} from './selection.js'
import {linked} from './structure.js'
import {wrap,unwrap,moveBranches,erase,duplicate,groupable} from './branches.js'
import {propose} from './changes.js'

const canGroup=()=>groupable(S.scene,selected())
export function canUnwrap(name){
    return name!=='Game'&&S.scene.entries.get(name)?.values.type==='group'&&
        !linked(S.scene,name)&&S.scene.nodes.some(n=>n.parent===name)
}
async function apply(names,build,picks,label) {
    const path=S.scene.path
    if(S.tab?.path!==path||S.tab.mode==='source')await act.open(path,'visual')
    if(path!==S.tab?.path||S.scene?.path!==path)throw Error(tr('请先回到原关卡','Return to the original level first'))
    if(await propose(build,picks)){
        if(!Array.isArray(picks)||picks.length)act.findEntity(Array.isArray(picks)?picks.at(-1):picks)
        toast(label+' · '+names.length+tr(' 个实体',' entities'))
    }
}
export async function groupSelection(){
    const names=selected()
    if(!canGroup())throw Error(tr('请在同一父实体下选择多个普通物件或灯光','Select multiple objects or lights with the same parent'))
    let i=1
    while(S.scene.entries.has('Group'+i))i++
    const name=await ask(tr('创建组','Create group'),'Group'+i,tr('保留世界位置。新组中心取所选实体的局部位置平均值。','Keeps world positions. Centers the group at the average local position of selected entities.'),tr('成组','Group'))
    if(!name)return
    await apply(names,view=>wrap(view,names,name),name,tr('已成组','Grouped'))
}
export async function ungroup(name=S.selected){
    if(many()||!canUnwrap(name))throw Error(tr('请选择一个含有子实体的普通组','Select a group with children'))
    const children=[]
    await apply(children,view=>unwrap(view,name,children),children,tr('已解组','Ungrouped'))
}
export async function copyBranches(names=selected(),requested){
    const copies=[]
    await apply(names,view=>duplicate(view,names,copies,requested),copies,tr('已复制','Copied'))
}
export async function removeBranches(){
    const names=selected(),parents=new Set(names.map(n=>S.scene.entries.get(n).parent))
    const summary=names.slice(0,4).join('、')+(names.length>4?'…':'')
    if(!await confirm(tr('删除 ','Delete ')+names.length+tr(' 个实体',' entities'),tr('从关卡草稿移除 ','Remove ')+summary+tr(' 和全部子实体？',' and all its children from the level draft?'),tr('删除','Delete'),true))return
    const parent=parents.size===1?[...parents][0]:'Game'
    await apply(names,view=>erase(view,names),parent,tr('已删除','Deleted'))
}
export function moveSelection(owner,names=selected()){
    return apply(names,view=>moveBranches(view,names,owner),names,tr('已保留世界姿态','World pose preserved'))
}
export function chooseOwner(names=selected()){
    const roots=names.map(id=>S.scene.entries.get(id))
    chooser(tr('移动到 · 保留世界姿态','Move to · Keep world pose'),q=>S.scene.nodes.filter(n=>!linked(S.scene,n.name)&&n.values.type!=='material'
        &&roots.some(item=>item.parent!==n.name)&&!roots.some(item=>item.start<=n.start&&item.end>=n.end)
        &&n.name.toLowerCase().includes(q.toLowerCase()))
        .map(n=>({label:n.name,detail:n.values.type||tr('根实体','Root'),icon:'Box',run:()=>moveSelection(n.name,names)})),tr('搜索目标实体','Find target entity'))
}
export function batchMenu(anchor){
    menu(anchor,[tr('已选 ','Selected ')+selected().length+tr(' 个实体',' entities'),['Scan',tr('定位视角','Frame selection'),()=>$('focus').click(),'F'],
        canGroup()&&['FolderPlus',tr('成组…','Group…'),groupSelection,'Ctrl G'],
        ['ListTree',tr('更改父实体…','Change parent…'),()=>chooseOwner()],['CopyPlus',tr('复制所选分支','Duplicate selected branches'),()=>copyBranches(),'Ctrl D'],
        ['Check',tr('仅保留 ','Keep only ')+S.selected,clearPick,'Esc'],null,['Trash2',tr('删除所选分支','Delete selected branches'),removeBranches,'Del','danger']])
}
export function batchToolbar(root){
    const row=el('div','batch-bar row')
    row.append(btn('FolderPlus',tr('成组 · Ctrl G','Group · Ctrl G'),groupSelection,tr('成组','Group'),'solid fill',14),
        btn('CopyPlus',tr('复制所选分支 · Ctrl D','Duplicate branches · Ctrl D'),()=>copyBranches(),tr('复制','Copy'),'solid fill',14),
        btn('ListTree',tr('更改父实体','Change parent'),()=>chooseOwner(),'','square',15),
        btn('Trash2',tr('删除所选分支','Delete selected branches'),removeBranches,'','square danger',15))
    row.firstChild.disabled=!canGroup()
    root.append(row)
    const hint=span(tr('以 ','Use ')+S.selected+tr(' 为基准。位置和角度联动，缩放按比例调整。其他属性只同步改过的分量。',
        ' as reference. Move and rotate together, scale proportionally. Only edited components of other properties are synced.'),'batch-note muted')
    root.append(hint)
}
