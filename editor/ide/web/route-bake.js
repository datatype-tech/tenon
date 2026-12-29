import {$,state as S,act,api,base,el,file,guard,input,setting,span,textOf,toast} from './core.js'
import {confirm,panel} from './dialogs.js'
import {replace} from './editor.js'
import {navigationClient} from './route-client.js'

const type=n=>n?.values?.mesh||n?.values?.type
const floor=n=>['plane','box','cube'].includes(type(n))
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
    if(!items.length)throw Error('关卡里需要一块平面或箱体作为地面')
    const last=setting('route:'+t.path)
    const fallback=items.find(n=>type(n)==='plane')||items.find(n=>n.name===S.selected)||items[0]
    const selected=[choice,last?.floor,'Floor','Ground'].find(key=>items.some(n=>n.name===key))||fallback.name
    const body=el('div','stack nav-options')
    const grid=el('div','nav-numbers'),sheet=el('select'),space=el('select')
    for(const n of items)sheet.add(new Option(n.name+'  ·  '+(type(n)==='plane'?'平面':'箱体上表面'),n.name))
    sheet.value=selected;sheet.id='route-floor'
    space.add(new Option('三维 · 保留高度','xyz'));space.add(new Option('平面 · XZ','xz'))
    space.value=last?.space==='xz'?'xz':'xyz'
    row(body,'地面实体',sheet)
    const cell=number('单元宽度',last?.cell??.25,.01),height=number('身高',last?.height??1.8,.001)
    const radius=number('半径',last?.radius??.3,0)
    row(grid,'单元宽度 · m',cell);row(grid,'半径 · m',radius);row(grid,'身高 · m',height)
    body.append(grid)
    row(body,'坐标',space)
    const name=input('工程相对路径',last?.path||t.path.replace(/\.tnm$/i,'.tnav'))
    name.id='route-file';name.required=true;row(body,'保存到工程',name)
    const hint=span('按身高检查净空，沿墙和地面边缘留出角色半径。箱体、球和柱体默认阻挡通行。可用 collider=none 排除装饰物。','small muted')
    const message=span('','small')
    body.append(hint,message)
    const result=panel('生成导航网格',body,[['','取消'],['ok','生成并检查','primary','Route']])
    const ok=$('modal').querySelector('[data-answer="ok"]')
    function valid(){
        const path=name.value.trim()
        const error=![cell,radius,height].every(f=>f.validity.valid)?'请检查半径、身高和单元宽度':
            !path.startsWith('assets/')||path.split('/').some(p=>!p||p==='.'||p==='..')||path.includes('\\')||!path.endsWith('.tnav')||base(path)==='.tnav'?'请填写 assets 内的 .tnav 文件名':''
        ok.disabled=!!error
        message.textContent=error||(file(path)?'同名文件已存在，确认后更新为可撤销的草稿':'将从当前场景草稿创建新文件')
        message.classList.toggle('warning',!!error)
    }
    body.oninput=valid;valid()
    if(await result!=='ok')return
    return {path:name.value.trim(),floor:sheet.value,space:space.value,cell:cell.valueAsNumber,
        radius:radius.valueAsNumber,height:height.valueAsNumber}
}

let active=false
export async function bakeNavigation(choice){
    if(active)return
    const t=S.tab
    if(!t||t.kind!=='scene'||t.mode==='source'||t.path!==S.scene?.path)throw Error('请先打开场景视图')
    if(!await act.flushScene([t]))return
    if(S.tab!==t||S.scene?.path!==t.path||textOf(t)!==S.scene?.input)throw Error('请等场景更新后再生成')
    const opts=await options(t,choice)
    if(!opts||S.tab!==t)return
    const {path,...params}=opts
    const previous=file(path)
    if(previous&&!previous.editable)throw Error('同名文件无法编辑，请换一个文件名')
    if(previous&&!await confirm('更新导航草稿','这会重新生成 '+path+' 的面、代价和连接。可撤销，保存后才会写回原文件。','更新'))return
    const source=textOf(t),client=navigationClient()
    active=true
    $('nav-build').disabled=true
    try{
        const target=previous?await act.open(path,undefined,false):null
        const prior=textOf(target)
        $('message').textContent='正在计算行走面和静态碰撞体…'
        const mesh=await client.request(source,{bake:base(t.path),...params})
        const small=mesh.faces.length<160
        const text=JSON.stringify(mesh,null,small?2:0)+'\n'
        if(new TextEncoder().encode(text).length>4194304)throw Error('网格超过 4 MiB，请调大单元宽度')
        if(!S.tabs.includes(t)||textOf(t)!==source||t.fields?.size)throw Error('场景已改变，请重新生成')
        if(target){
            if(!S.tabs.includes(target)||textOf(target)!==prior)throw Error('导航文档已改变，本次未更新')
            delete target.routeQuery
            replace(target,text,'navigation')
        }else{
            await api('create',{path,text,folder:false})
            await act.refresh()
        }
        setting('route:'+t.path,opts)
        if(S.tab===t)await act.open(path,'visual')
        toast(path+' · '+mesh.faces.length+' 个导航面'+(target?' · 草稿':''))
    }finally{
        client.close()
        active=false
        $('message').textContent=''
        $('nav-build').disabled=false
    }
}

export function routes(){
    act.bakeNavigation=bakeNavigation
    $('nav-build').onclick=guard(()=>bakeNavigation())
}
