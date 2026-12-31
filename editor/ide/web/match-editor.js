/** Edit the clip database independently of the replay inputs and the current camera. */
import {tr,state as S,act,el,span,btn,blank,on,guard,debounce,textOf,clamp} from './core.js'
import {isolateHistory} from './vendor.js'
import {change} from './editor.js'
import {readMatch,encodeMatch,label,unique} from './match-data.js'
import {posePreview} from './rig-pose.js'
import {layer} from './rig-layer.js'
import {contactStats} from './match-contact.js'
import {libraryReader,normalizeScope} from './match-libraries.js'
import {plot} from './match-plot.js'
import {intent,replay} from './match-replay.js'

function stats(v){
    const box=el('section','match-stats')
    const tags=[tr('候选姿势','Candidate poses'),tr('实际检查','Tested'),tr('跳过','Skipped'),tr('匹配代价','Match cost'),tr('选中帧','Selected frame'),tr('混合','Blend')]
    const output=tags.map(title=>{
        const field=el('span','match-metric'),value=el('output','mono')
        field.append(span(title,'small muted'),value)
        box.append(field)
        return value
    })
    function refresh(){
        const p=v.pose
        const values=v.valid?[p.rows,p.tested,p.skipped,p.cost.toFixed(4),
            p.sample,Math.round(p.weight*100)+'%']:tags.map(()=>'—')
        output.forEach((node,i)=>node.textContent=values[i])
    }
    return {box,refresh}
}

export function showMatch(tab,host){
    const root=el('div','match-editor')
    const bar=el('div','rig-tools row'),panes=el('div','match-panes')
    const stage=el('div','rig-stage'),state=span('','rig-info floating')
    const v=tab.match={tab,selected:0,bone:-1,tick:32,history:[],overlay:true,...tab.matchOptions,model:null,folded:new Set()}
    const current=v.current=()=>tab.match===v&&S.tab===tab&&root.isConnected&&tab.mode!=='source'
    v.documents=libraryReader(tab)
    v.plot=plot(v)
    const clock=replay(v)
    v.preview=posePreview(v,stage)
    v.layer=layer(v,stage)
    const metrics=stats(v)
    const title=span('','truncate match-title')
    const bones=btn('GitFork',tr('显示姿势关节','Show pose joints'),()=>{
        v.overlay=!v.overlay
        bones.setAttribute('aria-pressed',v.overlay)
        v.layer.draw()
    },tr('关节','Joints'),'solid',14)
    bones.setAttribute('aria-pressed',v.overlay)
    const reset=btn('Scan',tr('恢复模型相机','Reset model camera'),()=>{v.pause(false);v.camera=null;v.preview.render()})
    bar.append(btn('PanelLeft',tr('动作列表','Motion list'),()=>act.side('hierarchy',true)),title,el('i','fill'),bones,reset,
        btn('RefreshCw',tr('重新载入模型','Reload model'),()=>{v.pause(false);v.preview.render(false,true)}),
        btn('PanelRight',tr('匹配参数','Match settings'),()=>act.inspect('auto',true)))
    const hidden=el('div','match-progress')
    stage.append(state,hidden)
    panes.append(stage,v.plot.box)
    const sections=[bar,panes,metrics.box,clock.panel]
    root.append(...sections)
    host.replaceChildren(root)
    function redraw(inspect=false){
        if(!current())return
        const p=v.pose
        title.textContent=v.valid?tr('动作匹配  ·  ','Motion matching  ·  ')+p.rows+' × '+p.columns:tr('动作匹配','Motion matching')
        const source=p?.library?p.library+'  /  ':''
        state.textContent=v.valid?source+p.state+'  ·  '+p.elapsed.toFixed(2)+' / '+p.duration.toFixed(2)+' s':''
        if(v.valid&&p.retargeted)state.textContent+=tr('  ·  重定向','  ·  Retargeted')
        const plant=v.valid?p.plant:null
        if(plant?.feet.length)state.textContent+=tr('  ·  着地 ','  ·  Planted ')+plant.feet.filter(f=>f.locked).length+'/'+plant.feet.length
        state.hidden=!v.valid
        hidden.style.width=(v.valid?p.progress*100:0)+'%'
        metrics.refresh()
        v.plot.draw()
        v.layer.draw()
        act.refreshTree()
        if(inspect){S.asset=null;act.inspect()}
        contactStats(plant)
    }
    v.failed=()=>{
        if(!current())return
        stage.dataset.failed='true'
        redraw(true)
    }
    v.rendered=()=>{
        if(!current())return
        delete stage.dataset.failed
        const first=v.loaded!==v.data.model||v.reload
        v.loaded=v.data.model;v.reload=false
        redraw(first)
    }
    v.pick=i=>{
        v.pause()
        v.bone=i
        if(i>=0)v.overlay=true
        bones.setAttribute('aria-pressed',v.overlay)
        redraw(true)
    }
    v.select=i=>{
        v.pause(false)
        v.selected=i
        const c=v.data.clips[i]
        if(c.velocity||c.turn!==undefined)v.direct(intent(c))
        redraw(true)
    }
    v.edit=(fn,selected=v.selected)=>{
        if(!current()||textOf(tab)!==v.source)throw Error(tr('动作文件已更改，请重试','Motion file changed. Try again.'))
        if(!tab.editable)throw Error(tr('只读动作文件','Read-only motion file'))
        const next=structuredClone(v.data)
        fn(next)
        const source=encodeMatch(next)
        if(source===v.source)return
        v.selected=selected
        change(tab,{changes:{from:0,to:tab.cm.doc.length,insert:source},userEvent:'match',annotations:isolateHistory.of('full')})
        refresh()
    }
    v.add=()=>{
        const list=v.data.clips
        if(list.length>=128)throw Error(tr('已达到 128 个动作','Motion limit of 128 reached'))
        const used=new Set(list.map(label))
        const free=unique(v.model?.mesh?.clips||[]).find(name=>!used.has(name)&&!list.some(c=>c.clip===name))
        const next=free?{clip:free}:structuredClone(list[v.selected])
        if(!free){
            let n=2
            do next.name=tr('动作 ','Motion ')+n++
            while(used.has(next.name))
        }
        v.edit(d=>d.clips.push(next),list.length)
    }
    v.reorder=to=>v.edit(d=>{
        const [item]=d.clips.splice(v.selected,1)
        if(to>=0)d.clips.splice(to,0,item)
    },to>=0?to:Math.max(0,v.selected-1))
    function refresh(){
        if(!current())return
        changed.cancel();v.pause(false);v.preview.cancel()
        v.valid=false
        v.source=textOf(tab)
        try{v.data=readMatch(v.source)}catch(e){
            v.data=null
            const hint=blank('CircleAlert',tr('无法载入动作库','Unable to load motion library'),e.message)
            hint.append(btn('CodeXml',tr('修复动作文件','Repair motion file'),()=>act.open(tab.path,'source'),tr('查看源码','View source'),'solid',14))
            root.replaceChildren(hint)
            act.refreshTree();act.drawInspector();return
        }
        if(!bar.isConnected)root.replaceChildren(...sections)
        if((v.loaded||tab.matchOptions?.model)&&(v.loaded||tab.matchOptions.model)!==v.data.model){
            v.pose=null;v.model=null;v.intent=null;v.history=[];v.surface=undefined;v.camera=null;v.bone=-1
        }
        v.selected=clamp(v.selected,0,v.data.clips.length-1)
        if(!v.intent){
            const i=v.data.clips.findIndex(c=>c.velocity?.some(Boolean)||c.turn)
            v.selected=i<0?0:i
            v.intent=intent(v.data.clips[v.selected])
        }
        v.reload=true
        normalizeScope(v)
        clock.populate()
        redraw(true)
        v.preview.render()
    }
    const changed=v.changed=debounce(refresh,165)
    guard(refresh)()
    return ()=>{
        const {intent,selected,bone,tick,history,camera,overlay,scope,surface}=v
        tab.matchOptions={model:v.loaded,intent,selected,bone,tick,history,camera,overlay,scope,surface}
        changed.cancel();clock.close();v.preview.close();v.layer.close();v.plot.close()
        if(tab.match===v)delete tab.match
    }
}
on('change',tab=>tab.match?.changed())
