import {$,state as S,act,toast,btn,el,span} from './core.js'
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
    if(path!==S.tab?.path||S.scene?.path!==path)throw Error('请先回到原关卡')
    if(await propose(build,picks)){
        if(!Array.isArray(picks)||picks.length)act.findEntity(Array.isArray(picks)?picks.at(-1):picks)
        toast(label+' · '+names.length+' 个实体')
    }
}
export async function groupSelection(){
    const names=selected()
    if(!canGroup())throw Error('请在同一父实体下选择多个普通物件或灯光')
    let i=1
    while(S.scene.entries.has('Group'+i))i++
    const name=await ask('创建组','Group'+i,'保留世界位置。新组中心取所选实体的局部位置平均值。','成组')
    if(!name)return
    await apply(names,view=>wrap(view,names,name),name,'已成组')
}
export async function ungroup(name=S.selected){
    if(many()||!canUnwrap(name))throw Error('请选择一个含有子实体的普通组')
    const children=[]
    await apply(children,view=>unwrap(view,name,children),children,'已解组')
}
export async function copyBranches(names=selected(),requested){
    const copies=[]
    await apply(names,view=>duplicate(view,names,copies,requested),copies,'已复制')
}
export async function removeBranches(){
    const names=selected(),parents=new Set(names.map(n=>S.scene.entries.get(n).parent))
    const summary=names.slice(0,4).join('、')+(names.length>4?'…':'')
    if(!await confirm('删除 '+names.length+' 个实体','从关卡草稿移除 '+summary+' 和全部子实体？','删除',true))return
    const parent=parents.size===1?[...parents][0]:'Game'
    await apply(names,view=>erase(view,names),parent,'已删除')
}
export function moveSelection(owner,names=selected()){
    return apply(names,view=>moveBranches(view,names,owner),names,'已保留世界姿态')
}
export function chooseOwner(names=selected()){
    const roots=names.map(id=>S.scene.entries.get(id))
    chooser('移动到 · 保留世界姿态',q=>S.scene.nodes.filter(n=>!linked(S.scene,n.name)&&n.values.type!=='material'
        &&roots.some(item=>item.parent!==n.name)&&!roots.some(item=>item.start<=n.start&&item.end>=n.end)
        &&n.name.toLowerCase().includes(q.toLowerCase()))
        .map(n=>({label:n.name,detail:n.values.type||'根实体',icon:'Box',run:()=>moveSelection(n.name,names)})),'搜索目标实体')
}
export function batchMenu(anchor){
    menu(anchor,['已选 '+selected().length+' 个实体',['Scan','定位视角',()=>$('focus').click(),'F'],
        canGroup()&&['FolderPlus','成组…',groupSelection,'Ctrl G'],
        ['ListTree','更改父实体…',()=>chooseOwner()],['CopyPlus','复制所选分支',()=>copyBranches(),'Ctrl D'],
        ['Check','仅保留 '+S.selected,clearPick,'Esc'],null,['Trash2','删除所选分支',removeBranches,'Del','danger']])
}
export function batchToolbar(root){
    const row=el('div','batch-bar row')
    row.append(btn('FolderPlus','成组 · Ctrl G',groupSelection,'成组','solid fill',14),
        btn('CopyPlus','复制所选分支 · Ctrl D',()=>copyBranches(),'复制','solid fill',14),
        btn('ListTree','更改父实体',()=>chooseOwner(),'','square',15),
        btn('Trash2','删除所选分支',removeBranches,'','square danger',15))
    row.firstChild.disabled=!canGroup()
    root.append(row)
    const hint=span('以 '+S.selected+' 为基准。位置和角度联动，缩放按比例调整。其他属性只同步改过的分量。','batch-note muted')
    root.append(hint)
}
