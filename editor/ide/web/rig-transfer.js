import {relative} from './structure.js'
import {tr,state as S,span,btn,el,toast} from './core.js'
import {panel} from './dialogs.js'
import {modelPath,resolve} from './rig-data.js'
import {names} from './rig-create.js'
import {choice,field,options,toggle,weight} from './rig-input.js'

async function source(v){
    v.pause()
    const available=[...S.files.values()].filter(f=>f.kind!=='dir'&&f.path.startsWith('assets/')&&modelPath(f.path))
        .map(f=>relative(v.tab.path,f.path))
    if(!available.length)return toast(tr('请先把源模型导入 assets','Import a source model under assets first'))
    const path=options(available,v.data.transfer?.model||available.find(x=>x!==v.data.model)||available[0])
    const box=el('div','stack rig-add'),row=el('label','row')
    row.append(span(tr('动画来源','Animation source')),path)
    box.append(row,el('p','small muted',tr('按同名骨骼与表情自动匹配。在映射表中可改绑或排除通道。替换源模型会重置映射。','Bones and expressions match by name. Remap or exclude channels in the table. Replacing the source resets mappings.')))
    if(await panel(tr('重定向来源','Retarget source'),box,[['cancel',tr('取消','Cancel')],['yes',tr('读取动画','Read animations'),'primary','Link']])!=='yes')return
    const model=await v.preview.load(resolve(v.tab,path.value))
    if(!v.current())return
    const clip=model.clips.find(c=>c.name)
    if(!clip)throw Error(tr('源模型没有命名动画','No named source animations'))
    v.sourceRig=model
    v.update({...v.data,transfer:{model:path.value,clip:clip.name,face:true,loop:true}})
}

/** Edit a copy so cancellation never changes an animation, even when the input preview failed. */
export async function editMappings(template,model,pose,motion){
    const transfer=structuredClone(template)
    const required=new Set(motion?.bones||[])
    const box=el('div','stack rig-mapping')
    const all=el('div','stack rig-map-list')
    const mode=options([['bones',tr('骨骼','Rig')],['shapes',tr('表情','Expression')]],'bones')
    if(motion&&transfer.face===false)mode.disabled=true
    const filter=el('input','fill')
    filter.placeholder=tr('搜索目标名称','Search targets')
    const head=el('div','row')
    head.append(mode,filter,btn('RotateCcw',tr('当前类别恢复同名匹配','Match this category by name'),()=>{delete transfer[mode.value];draw()},tr('自动','Auto'),'solid'))
    const help=motion?tr('姿势关节排在最前，根骨骼自动对应','Pose joints come first. Motion roots are paired automatically.')
        :tr('目标通道　←　源模型 · 保留原动作会跳过此通道','Target ← Source · Keep original to skip a channel')
    box.append(head,span(help,'small muted'),all)
    function list(input){
        return mode.value==='bones'?names(input.nodes):[...new Set(input.shapes.map(s=>s.name).filter(Boolean))]
    }
    function draw(){
        const key=mode.value
        const map=new Map(Object.entries(transfer[key]||{}))
        const src=list(model),labels=list(pose)
        if(key==='bones'&&motion)labels.sort((a,b)=>Number(required.has(b))-Number(required.has(a)))
        all.replaceChildren()
        let count=0
        for(const name of labels){
            if(key==='bones'&&motion&&name===motion.root)continue
            if(!name.toLowerCase().includes(filter.value.trim().toLowerCase()))continue
            if(++count>64){all.append(span(tr('还有更多，请搜索名称','Search by name for more'),'muted small'));break}
            const automatic=src.includes(name)?tr('自动 · ','Auto · ')+name:tr('无同名通道','No name match')
            const must=key==='bones'&&required.has(name)
            const skip=must?[]:[['off',motion?tr('保留绑定姿势','Use rest pose'):tr('保留原动作','Keep original')]]
            const choices=[['auto',automatic],...skip,...src.map((n,i)=>[String(i),n])]
            const value=!map.has(name)?'auto':map.get(name)===''?'off':String(src.indexOf(map.get(name)))
            const sel=choice(all,name,choices,value,next=>{
                if(next==='auto')map.delete(name)
                else map.set(name,next==='off'?'':src[+next])
                transfer[key]=Object.fromEntries(map)
                sel.setAttribute('aria-invalid',String(must&&next==='auto'&&!src.includes(name)))
            })
            sel.title=name
            if(must)sel.setAttribute('aria-invalid',String(!src.includes(map.get(name)??name)))
        }
        if(!count)all.append(span(tr('未找到可用通道','No usable channels'),'muted'))
    }
    mode.onchange=filter.oninput=draw
    draw()
    if(await panel(tr('通道映射','Channel mapping'),box,[['cancel',tr('取消','Cancel')],['yes',tr('应用映射','Apply mapping'),'primary','Check']],'rig-map-dialog')==='yes'){
        if(transfer.root&&transfer.bones?.[transfer.root]==='')delete transfer.root
        return transfer
    }
}

async function mappings(v){
    const data=v.data
    const transfer=await editMappings(data.transfer,v.sourceRig,v.pose)
    if(transfer&&v.data===data&&v.current())v.update({...data,transfer})
}

export function transferTools(v,box){
    const link=v.data.transfer
    const select=btn('Link',tr('选择重定向来源','Choose retarget source'),()=>source(v),link?.model||tr('添加重定向来源','Add retarget source'),'solid action')
    box.append(select)
    if(!link)return
    function patch(data){v.update({...v.data,transfer:{...link,...data}})}
    const model=v.sourceRig
    if(model){
        choice(box,tr('动画','Animation'),model.clips.map(c=>c.name).filter(Boolean),link.clip,clip=>patch({clip}))
        if(v.pose){
            const valid=new Set(names(model.nodes))
            const roots=names(v.pose.nodes).filter(n=>valid.has(Object.hasOwn(link.bones||{},n)?link.bones[n]:n))
            choice(box,tr('根位移','Root motion'),[['',tr('保留原位移','Keep original motion')],...roots],link.root,root=>patch({root}))
            if(link.root)field(box,tr('位移倍率','Motion scale'),link.ratio??1,ratio=>patch({ratio}),[0,10000,'any'])
            box.append(btn('ListTree',tr('编辑通道映射','Edit mapping'),()=>mappings(v),tr('通道映射','Channel mapping'),'solid action'))
        }
    }
    weight(box,tr('混合','Blend'),link.weight??1,weight=>patch({weight}))
    toggle(box,tr('重定向表情','Retarget expressions'),link.face??true,face=>patch({face}))
    toggle(box,tr('循环源动画','Loop source animation'),link.loop??true,loop=>patch({loop}))
    box.append(btn('Unlink',tr('移除重定向','Remove retargeting'),()=>v.update({...v.data,transfer:undefined}),tr('移除重定向','Remove retargeting'),'small'))
}
