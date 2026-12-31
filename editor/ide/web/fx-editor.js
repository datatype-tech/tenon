import {tr,state as S,act,el,btn,blank,on,guard,debounce,textOf,clamp} from './core.js'
import {isolateHistory} from './vendor.js'
import {change} from './editor.js'
import {readEffect,encodeEffect,duration} from './fx-data.js'
import {initialCamera} from './fx-orbit.js'
import {addEmitter,createEffect} from './fx-presets.js'
import {clock} from './fx-clock.js'
import {preview} from './fx-preview.js'
export {createEffect}

export function showEffect(tab,host){
    const root=el('div','fx-editor')
    const tools=el('div','row fx-tools'),stage=el('div','fx-stage')
    const v=tab.fx={tab,selected:0,camera:initialCamera(),grid:true,gizmos:true,...tab.fxOptions}
    const current=v.current=()=>tab.fx===v&&S.tab===tab&&root.isConnected&&tab.mode!=='source'
    v.add=()=>addEmitter(v)
    const timeline=clock(v)
    const config=btn('SlidersHorizontal',tr('系统设置','System settings'),()=>{v.select(-1);act.inspect('auto',true)})
    const tree=btn('PanelLeft',tr('发射器列表','Emitter list'),()=>act.side('hierarchy',true))
    const snapshot=btn('Camera',tr('光追快照','Ray-traced snapshot'),()=>display.trace(),tr('光追快照','Ray-traced snapshot'),'solid',14)
    snapshot.disabled=true
    const display=preview(v,stage,snapshot)
    Object.assign(v,{seek:timeline.seek,pause:timeline.pause,draw:display.draw,
        preview:display.sample,clearImage:display.clear})
    const home=btn('Scan',tr('恢复粒子相机','Reset particle camera'),()=>{v.camera=initialCamera();display.clear();v.draw()})
    const add=btn('Plus',tr('添加发射器','Add emitter'),v.add,tr('发射器','Emitters'),'solid',14)
    const info=btn('PanelRight',tr('发射参数','Emission'),()=>act.inspect('auto',true))
    function toggle(name,title,key){
        const b=btn(name,title,()=>{
            display.clear()
            v[key]=!v[key]
            b.setAttribute('aria-pressed',v[key])
            v.draw()
        })
        b.setAttribute('aria-pressed',v[key])
        return b
    }
    tools.append(tree,config,add,el('div','fill'),toggle('Grid3x3',tr('地面网格','Floor grid'),'grid'),
        toggle('Target',tr('发射点','Emit point'),'gizmos'),home,snapshot,info)
    const children=[tools,stage,timeline.box]
    root.append(...children);host.replaceChildren(root)
    function refreshUI(){
        S.asset=null
        add.disabled=!tab.editable||v.data.emitters.length>=32
        timeline.display(true)
        act.refreshTree()
        act.inspect()
    }
    v.select=i=>{
        if(!current()||!v.data)return
        v.pause(false)
        v.selected=i
        display.clear()
        refreshUI()
        v.draw()
    }
    v.change=fn=>{
        if(!current()||!v.data||textOf(tab)!==v.source)throw Error(tr('粒子资源已更改，请重试','Particle asset changed. Try again.'))
        if(!tab.editable)throw Error(tr('资源只读','Read-only asset'))
        v.pause(false)
        const next=structuredClone(v.data)
        let selected,text
        try{
            selected=fn(next.emitters[v.selected],next)
            text=encodeEffect(next)
        }catch(error){
            refreshUI()
            throw error
        }
        if(text===v.source)return
        if(Number.isInteger(selected))v.selected=selected
        change(tab,{changes:{from:0,to:tab.cm.doc.length,insert:text},userEvent:'effect',
            annotations:isolateHistory.of('full')})
        load()
    }
    function load(){
        if(!current())return
        changed.cancel()
        v.pause(false)
        display.cancel()
        v.source=textOf(tab)
        try{v.data=readEffect(v.source)}
        catch(error){
            v.data=null
            const hint=blank('CircleAlert',tr('粒子系统无法读取','Unable to read particle system'),error.message)
            hint.append(btn('CodeXml',tr('修复粒子资源','Repair particle asset'),()=>act.open(tab.path,'source'),tr('查看源码','View source'),'solid'))
            root.replaceChildren(hint)
            act.refreshTree()
            act.drawInspector()
            return
        }
        if(!tools.isConnected)root.replaceChildren(...children)
        v.selected=clamp(v.selected,-1,v.data.emitters.length-1)
        v.time=clamp(v.time??Math.min(1.6,duration(v.data)*.45),0,duration(v.data))
        refreshUI()
        display.sample()
    }
    const changed=v.changed=debounce(guard(load),150)
    guard(load)()
    return ()=>{
        tab.fxOptions={selected:v.selected,time:v.time,camera:v.camera,grid:v.grid,gizmos:v.gizmos}
        changed.cancel();timeline.close();display.close()
        if(tab.fx===v)delete tab.fx
    }
}
on('change',t=>t.fx?.changed())
