import {tr,state as S,act,el,span,btn,blank,on,guard,debounce,textOf,clamp} from './core.js'
import {isolateHistory} from './vendor.js'
import {change} from './editor.js'
import {readRig,encodeRig} from './rig-data.js'
import {posePreview} from './rig-pose.js'
import {layer} from './rig-layer.js'
import {timeline} from './rig-timeline.js'
import {displayFit} from './rig-body.js'
import {addControl} from './rig-create.js'

export function showRig(tab,host){
    const root=el('div','rig-editor')
    const bar=el('div','rig-tools row'),stage=el('div','rig-stage')
    const clip=el('select'),count=span('','rig-info floating')
    clip.setAttribute('aria-label',tr('基础动画','Base animation'))
    const v=tab.rig={tab,selected:0,time:0,clip:'',overlay:true,bone:-1,hidden:new Set(),...tab.rigOptions,model:null}
    const current=v.current=()=>tab.rig===v&&S.tab===tab&&root.isConnected&&tab.mode!=='source'
    v.preview=posePreview(v,stage)
    v.layer=layer(v,stage)
    const clock=timeline(v)
    v.pause=clock.pause
    v.add=()=>addControl(v)
    const bones=btn('GitFork',tr('叠加骨架','Overlay skeleton'),()=>{
        v.overlay=!v.overlay
        bones.setAttribute('aria-pressed',v.overlay)
        v.layer.draw()
    },tr('骨架','Skeleton'),'solid',14)
    bones.setAttribute('aria-pressed',v.overlay)
    const reset=btn('Scan',tr('恢复模型相机','Reset model camera'),()=>{v.pause(false);v.camera=null;v.preview.render()})
    const inspect=btn('PanelRight',tr('控制参数','Control parameters'),()=>act.inspect('auto',true))
    const add=btn('Plus',tr('添加骨骼控制','Add rig control'),v.add,tr('控制','Controls'),'solid',15)
    const tree=btn('PanelLeft',tr('骨架层级','Rig hierarchy'),()=>act.side('hierarchy',true))
    const reload=btn('RefreshCw',tr('重新载入模型','Reload model'),()=>{v.pause(false);v.preview.render(false,true)})
    add.disabled=true
    bar.append(tree,clip,el('div','fill'),bones,reset,reload,add,inspect)
    const fit=el('output','rig-fit floating')
    fit.hidden=true
    stage.append(count,fit)
    clip.onchange=()=>{v.clip=clip.value;clock.seek(0)}
    const sections=[bar,stage,clock.box]
    root.append(...sections)
    host.replaceChildren(root)
    function redraw(){
        if(!current())return
        v.layer.draw()
        clock.display()
        S.asset=null
        act.refreshTree()
        act.inspect()
    }
    v.select=i=>{
        v.pause()
        v.selected=i
        const c=v.data.controls[i]
        v.bone=c?.type==='shape'?-1:v.pose?.nodes.findIndex(n=>n.name===c?.bone)??-1
        redraw()
    }
    v.pick=i=>{
        v.pause()
        const name=v.pose.nodes[i].name
        const control=v.data.controls.findIndex(c=>c.bone===name||c.tip===name)
        if(control>=0)v.selected=control
        v.bone=i
        redraw()
    }
    v.rendered=()=>{
        if(!current())return
        const c=v.data.controls[v.selected]
        const clips=v.model.mesh.clips
        const first=!clip.options.length
        if(first||v.loaded!==v.data.model){
            clip.replaceChildren(new Option(tr('绑定姿势','Bind pose'),''),...clips.filter(c=>c.name).map(c=>new Option(c.name,c.name)))
            v.loaded=v.data.model
            clip.value=v.clip
        }
        add.disabled=!tab.editable||v.data.controls.length>=128
        displayFit(fit,v.pose,v.data.body)
        count.textContent=(c?c.name+' · ':'')+v.pose.nodes.length+tr(' 个节点',' nodes')
        if(v.bone<0&&c?.bone)v.bone=v.pose.nodes.findIndex(n=>n.name===c.bone)
        if(clock.active||v.previewing)v.layer.draw()
        else redraw()
    }
    v.update=(next,selected)=>{
        if(!current()||textOf(tab)!==v.source)throw Error(tr('控制文件已更改，请重试','Rig changed. Try again.'))
        if(!tab.editable)throw Error(tr('只读控制文件','Read-only rig'))
        const text=encodeRig(next)
        if(v.source===text)return
        v.pause(false)
        if(selected!==undefined){
            v.selected=selected
            const bone=next.controls[selected]?.bone
            v.bone=bone?v.pose?.nodes.findIndex(n=>n.name===bone)??-1:-1
        }
        change(tab,{changes:{from:0,to:tab.cm.doc.length,insert:text},userEvent:'rig',annotations:isolateHistory.of('full')})
        refresh()
    }
    v.edit=fn=>{
        const next=structuredClone(v.data)
        fn(next.controls[v.selected])
        v.update(next)
    }
    function refresh(){
        if(!current())return
        changed.cancel()
        v.pause(false)
        v.source=textOf(tab)
        try{v.data=readRig(v.source)}
        catch(e){
            fit.hidden=true
            v.preview.cancel()
            v.data=null
            const hint=blank('CircleAlert',tr('无法载入骨骼控制','Unable to load rig'),e.message)
            hint.append(btn('CodeXml',tr('修复控制文件','Repair rig'),()=>act.open(tab.path,'source'),tr('查看源码','View source'),'solid',14))
            root.replaceChildren(hint)
            act.drawInspector();return
        }
        if(!bar.isConnected)root.replaceChildren(...sections)
        v.selected=clamp(v.selected,0,Math.max(0,v.data.controls.length-1))
        if((v.loaded||tab.rigOptions?.model)&& (v.loaded||tab.rigOptions.model)!==v.data.model){v.clip='';v.time=0;v.camera=null;v.pose=null;v.bone=-1}
        fit.hidden=true
        v.valid=false
        redraw()
        v.preview.render()
    }
    const changed=v.changed=debounce(refresh,175)
    guard(refresh)()
    return ()=>{
        tab.rigOptions={model:v.loaded,selected:v.selected,bone:v.bone,time:v.time,camera:v.camera,overlay:v.overlay,clip:v.clip}
        changed.cancel();clock.close();v.preview.close();v.layer.close()
        if(tab.rig===v)delete tab.rig
    }
}
on('change',tab=>tab.rig?.changed())
