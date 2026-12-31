import {tr,$,state as S,act,api,el,btn,span,base,demo,guard,modified,input,file,toast} from './core.js'
import {panel} from './dialogs.js'
import {gridMap,regionData} from './grid-map.js'

import {carryFields} from './grid-carry.js'
import {tierFields} from './grid-tiers.js'

const fields=[
    ['cell',tr('单元边长 / m','Cell size / m'),12,.25,100000],['near',tr('近景范围 / m','Near range / m'),6,0,100000],
    ['far',tr('远景范围 / m','Far range / m'),36,.25,1000000],['ratio',tr('目标三角形 / %','Triangles / %'),25,1,100],
    ['error',tr('简化容差 / m','Tolerance / m'),.12,0,10000],['budget_kib',tr('资源预算 / KiB','Budget / KiB'),32768,64,524288],
    ['models_kib',tr('模型缓存 / KiB','Model cache / KiB'),8192,0,262144]
]
function dirtyCheck(){
    if(modified().length)throw Error(tr('分区使用已保存的资源，请先全部保存','Save all changes before partitioning'))
}

function formFields(body,name,options){
    const values={},form=el('form','grid-fields')
    const add=(key,title,control)=>{
        const row=el('label','stack')
        row.append(span(title,'small sub'),control)
        control.id='grid-'+key
        values[key]=control
        form.append(row)
    }
    const target=input(tr('分区名称','Partition name'),name)
    target.required=true
    target.pattern='[A-Za-z_][A-Za-z_0-9]{0,63}'
    add('name',tr('分区名称','Partition name'),target)
    for(const [key,label,fallback,min,max] of fields){
        const value=options[key]
        const control=input(label,value===undefined?fallback:key==='ratio'?value*100:value,'number')
        control.required=true
        control.min=min
        control.max=max
        control.step=key.endsWith('_kib')?1:'any'
        add(key,label,control)
    }
    const levels=tierFields(form,values,options.tiers)
    const pin=input(tr('例如 Hero, Door','e.g. Hero, Door'),(options.always||[]).join(', '))
    add('always',tr('常驻实体 · 逗号分隔','Persistent entities · comma separated'),pin)
    const check=input(tr('加入流送清单','Add to stream list'),'','checkbox')
    check.checked=!!options.stream
    add('stream',tr('加入 tenon.stream','Add to tenon.stream'),check)
    const carry=carryFields(form,pin,options.carry)
    form.onsubmit=e=>e.preventDefault()
    body.append(form)
    return {form,read(){
        const opts={always:pin.value.split(/[,，\s]+/).filter(Boolean),stream:check.checked}
        for(const [key] of fields)opts[key]=values[key].valueAsNumber
        opts.ratio/=100
        const state=carry()
        if(state.length)opts.carry=state
        const tiers=levels()
        if(tiers.length)opts.tiers=tiers
        return {name:target.value,options:opts}
    }}
}

/** A second pass rechecks the exact project revision and loads every region before publishing. */
export async function makeGrid(path=S.tab?.path,world){
    if(demo)throw Error(tr('生成分区需要本地 Tenon SDK，已有的 .tnw 分区图可直接查看','Install the local Tenon SDK to build partitions. Existing .tnw maps can be viewed here'))
    if(!path?.startsWith('assets/')||!path.endsWith('.tnm')||!file(path))
        throw Error(tr('请先打开 assets 下的场景','Open a scene under assets first'))
    dirtyCheck()
    const name=world?base(S.tab.path).slice(0,-4):base(path).slice(0,-4)+'World'
    const body=el('div','grid-form'),inputs=el('div','grid-inputs stack scroller')
    const view=el('div','grid-overview'),info=el('div','grid-preview-info')
    inputs.append(span(path,'grid-path truncate'))
    const fields=formFields(inputs,name,world?.grid?.options||{})
    inputs.append(span(tr('以完整实体树为单位划分。灯光、相机和大型地面保留在主场景。','Keeps entity trees together. Lights, cameras and large ground surfaces stay in the main scene.'),'muted small'))
    const stage=el('div','grid-stage'),hint=span(tr('设置范围后生成预览','Set ranges to build a preview'),'muted')
    stage.append(hint)
    info.append(span(tr('预览不会写入工程文件。','Previews leave project files untouched.'),'muted small'))
    view.append(stage,info)
    body.append(inputs,view)
    const answer=panel(tr('生成世界分区','Build world partition'),body,[['',tr('取消','Cancel')],['write',tr('生成分区','Build partition'),'primary','Layers']],'grid-dialog')
    const modal=$('modal'),actions=modal.querySelector('.modal-actions')
    const apply=actions.querySelector('[data-answer=write]')
    const preview=btn('Scan',tr('预览区域','Preview regions'),plan,tr('预览区域','Preview regions'),'solid')
    preview.id='grid-preview'
    actions.insertBefore(preview,apply)
    apply.disabled=true
    let revision='',map,version=0
    fields.form.oninput=()=>{
        version++
        apply.disabled=true
        info.replaceChildren(span(tr('参数已改变，请重新生成预览。','Settings changed. Refresh the preview.'),'muted small'))
        stage.classList.add('stale')
    }
    async function plan(){
        dirtyCheck()
        if(!fields.form.reportValidity())return
        const request=++version
        apply.disabled=preview.disabled=true
        info.replaceChildren(span(tr('正在读取场景、合并材质并简化几何…','Reading the scene, merging materials and simplifying geometry…'),'sub small'))
        try{
            const data=await api('grid',{action:'plan',path,...fields.read()})
            if(request!==version||!body.isConnected||!modal.open)return
            map?.close()
            stage.replaceChildren()
            stage.classList.remove('stale')
            const {world:w,add,update,reuse}=data,q=w.grid.totals
            map=gridMap(stage,regionData(w),w.grid,i=>map.select(i))
            info.replaceChildren(span(q.cells+tr(' 个单元  ·  ',' cells  ·  ')+q.regions+tr(' 个区域  ·  ',' regions  ·  ')+q.proxies+tr(' 个远景模型',' distant models')),
                span(tr('远景三角形  ','Distant triangles  ')+q.original.toLocaleString()+' → '+q.distant.toLocaleString(),'sub'),
                span(tr('新增 ','Add ')+add.length+tr('  ·  更新 ','  ·  Updated ')+update.length+tr('  ·  复用 ','  ·  Reused ')+reuse.length+'  ·  '+data.path,'small muted'))
            if(q.clusters!==undefined)
                info.append(span(q.clusters+tr(' 个远景组合  ·  各区域合计减少 ',' distant clusters  ·  Saved ')+q.savedLayers+tr(' 个场景引用',' scene references'),'grid-saving'))
            revision=data.revision
            apply.disabled=false
        }catch(error){
            if(request===version)info.replaceChildren(span(error.message,'grid-warning'))
        }finally{preview.disabled=false}
    }
    try{
        if(await answer!=='write')return
        dirtyCheck()
        if(!revision||apply.disabled)return
        map?.close()
        $('message').textContent=tr('正在验证每个区域…','Validating each region…')
        try{
            const data=await api('grid',{action:'build',path,...fields.read(),revision})
            await act.refresh()
            for(const tab of S.tabs)if(data.update.includes(tab.path))await act.checkDisk(tab)
            await act.open(data.path,'visual')
            toast(data.world.regions.length+tr(' 个区域已就绪 · ',' regions ready · ')+data.path)
        }finally{$('message').textContent=''}
    }finally{version++;map?.close()}
}

export function gridTools(){
    act.makeGrid=makeGrid
    const create=$('world-build')
    create.hidden=demo
    create.onclick=guard(()=>makeGrid())
}
