import {tr,$,state as S,act,api,base,el,file,guard,input,setting,span,textOf,toast,query,tabFor} from './core.js'
import {gridTools} from './grid-dialog.js'
import {confirm,panel} from './dialogs.js'
import {replace} from './editor.js'
import {floorOptions} from './route-floors.js'
import {resource} from './surface-asset.js'
import {readTerrain} from './land-data.js'
import {navigationClient} from './route-client.js'

const type=n=>n?.values?.mesh||n?.values?.type
const floor=n=>['plane','box','cube','terrain'].includes(type(n))
function number(title,initial,min) {
    const f=input(title,initial,'number')
    f.min=min;f.max=1000;f.required=true;f.step='any'
    return f
}
function row(form,label,field){
    const wrap=el('label','stack')
    wrap.append(span(label,'small muted'),field)
    form.append(wrap)
}

async function options(t,choice){
    const items=S.scene.nodes.filter(floor)
    if(!items.length)throw Error(tr('请选择平面、箱体或地形作为地面','Choose a plane, box or terrain as ground'))
    const last=setting('route:'+t.path)
    const fallback=items.find(n=>type(n)==='plane')||items.find(n=>n.name===S.selected)||items[0]
    const selected=[choice,last?.floor?.split(',')[0],'Floor','Ground'].find(key=>items.some(n=>n.name===key))||fallback.name
    const body=el('div','stack nav-options')
    const grid=el('div','nav-numbers'),sheet=el('select'),space=el('select')
    for(const n of items)sheet.add(new Option(n.name+'  ·  '+(type(n)==='terrain'?tr('地形','Terrain'):type(n)==='plane'?tr('平面','Plane'):tr('箱体上表面','Box top')),n.name))
    sheet.value=selected;sheet.id='route-floor'
    space.add(new Option(tr('三维 · 保留高度','3D · keep height'),'xyz'));space.add(new Option(tr('平面 · XZ','Flat · XZ'),'xz'))
    space.value=last?.space==='xz'?'xz':'xyz'
    row(body,tr('地面实体','Ground entity'),sheet)
    const cell=number(tr('单元宽度','Cell size'),last?.cell??.25,.01),height=number(tr('身高','Agent height'),last?.height??1.8,.001)
    const radius=number(tr('半径','Radius'),last?.radius??.3,0)
    row(grid,tr('单元宽度 · m','Cell size · m'),cell);row(grid,tr('半径 · m','Radius · m'),radius);row(grid,tr('身高 · m','Height · m'),height)
    body.append(grid)
    row(body,tr('坐标','Coordinates'),space)
    const floors=floorOptions(body,items,sheet,space,last)
    const name=input(tr('工程相对路径','Project-relative path'),last?.path||t.path.replace(/\.tnm$/i,'.tnav'))
    name.id='route-file';name.required=true;row(body,tr('保存到工程','Save to project'),name)
    const hint=span(tr('按身高检查净空，沿墙和地面边缘留出角色半径。箱体、球和柱体默认阻挡通行。可用 collider=none 排除装饰物。',
        'Checks headroom and keeps the agent radius clear of walls and edges. Boxes, spheres and columns block movement. Set collider=none for decoration.'),'small muted')
    const message=span('','small')
    body.append(hint,message)
    const result=panel(tr('生成导航网格','Build navmesh'),body,[['',tr('取消','Cancel')],['ok',tr('生成并检查','Build and inspect'),'primary','Route']])
    const ok=$('modal').querySelector('[data-answer="ok"]')
    function valid(){
        const path=name.value.trim()
        const error=![cell,radius,height].every(f=>f.validity.valid)?tr('请检查半径、身高和单元宽度','Check radius, height and cell size'):
            !path.startsWith('assets/')||path.split('/').some(p=>!p||p==='.'||p==='..')||path.includes('\\')||!path.endsWith('.tnav')||base(path)==='.tnav'?tr('请填写 assets 内的 .tnav 文件名','Enter a .tnav name under assets'):''
        const issue=floors.error()||error
        ok.disabled=!!issue
        message.textContent=issue||(file(path)?tr('同名文件已存在，确认后更新为可撤销的草稿','File exists. Confirm to update as an undoable draft'):tr('将从当前场景草稿创建新文件','Creates a file from the current scene draft'))
        message.classList.toggle('warning',!!issue)
    }
    body.oninput=valid;valid()
    if(await result!=='ok')return
    return {path:name.value.trim(),floor:floors.selected(),slope:floors.slope(),space:space.value,cell:cell.valueAsNumber,
        radius:radius.valueAsNumber,height:height.valueAsNumber}
}

let active=false
export async function bakeNavigation(choice){
    if(active)return
    const t=S.tab
    if(!t||t.kind!=='scene'||t.mode==='source'||t.path!==S.scene?.path)throw Error(tr('请先打开场景视图','Open the scene view first'))
    if(!await act.flushScene([t]))return
    if(S.tab!==t||S.scene?.path!==t.path||textOf(t)!==S.scene?.input)throw Error(tr('请等场景更新后再生成','Wait for the scene to update'))
    const opts=await options(t,choice)
    if(!opts||S.tab!==t)return
    const {path,...params}=opts
    const previous=file(path)
    if(previous&&!previous.editable)throw Error(tr('同名文件无法编辑，请换一个文件名','File cannot be edited. Choose a different name'))
    if(previous&&!await confirm(tr('更新导航草稿','Update navmesh draft'),tr('这会重新生成 ',
        'Rebuild faces, costs and links for ')+path+tr(' 的面、代价和连接。可撤销，保存后才会写回原文件。','. You can undo before saving the file.'),tr('更新','Update')))return
    const source=textOf(t),client=navigationClient()
    const owner=S.scene.nodes.find(n=>n.name===params.floor)
    const asset=type(owner)==='terrain'?resource(t.path,owner.values.src):null
    const terrain=async()=>textOf(tabFor(asset))??(await api(query('document',asset))).text
    active=true
    $('nav-build').disabled=true
    try{
        const target=previous?await act.open(path,undefined,false):null
        const prior=textOf(target)
        $('message').textContent=tr('正在计算行走面和静态碰撞体…','Computing walkable surfaces and static colliders…')
        if(asset){
            params.terrain=await terrain()
            readTerrain(params.terrain)
        }
        const mesh=await client.request(source,{bake:base(t.path),...params})
        if(asset&&params.terrain!==await terrain())throw Error(tr('地形已改变，请重新生成','Terrain changed. Rebuild the mesh'))
        const small=mesh.faces.length<160
        const text=JSON.stringify(mesh,null,small?2:0)+'\n'
        if(new TextEncoder().encode(text).length>4194304)throw Error(tr('网格超过 4 MiB，请调大单元宽度','Mesh exceeds 4 MiB. Increase cell size'))
        if(!S.tabs.includes(t)||textOf(t)!==source||t.fields?.size)throw Error(tr('场景已改变，请重新生成','Scene changed. Rebuild the mesh'))
        if(target){
            if(!S.tabs.includes(target)||textOf(target)!==prior)throw Error(tr('导航文档已改变，本次未更新','Navigation changed. Update canceled'))
            delete target.routeQuery
            replace(target,text,'navigation')
        }else{
            await api('create',{path,text,folder:false})
            await act.refresh()
        }
        setting('route:'+t.path,opts)
        if(S.tab===t)await act.open(path,'visual')
        toast(path+' · '+mesh.faces.length+tr(' 个导航面',' navigation faces')+(target?tr(' · 草稿',' · Draft'):''))
    }finally{
        client.close()
        active=false
        $('message').textContent=''
        $('nav-build').disabled=false
    }
}

export function routes(){
    gridTools()
    act.bakeNavigation=bakeNavigation
    $('nav-build').onclick=guard(()=>bakeNavigation())
}
