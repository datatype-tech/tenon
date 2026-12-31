import {tr,state as S,act,el,btn,blank,on,guard,debounce,textOf,clamp,demo} from './core.js'
import {isolateHistory} from './vendor.js'
import {change} from './editor.js'
import {options} from './rig-input.js'
import {current,family,readPhysics,encodePhysics} from './physics-data.js'
import {camera} from './physics-space.js'
import {viewport} from './physics-stage.js'
import {addBody,addJoint} from './physics-presets.js'
import {throwBody,sampler} from './physics-samples.js'
import {skin} from './physics-skin.js'
import {clock} from './physics-clock.js'

export {createPhysics} from './physics-presets.js'

/** Open a source-backed physical assembly. All inspector and gizmo edits are independent
 * undo transactions, while camera changes and trial impulses stay local to this view.
 * @param {object} tab Open document.
 * @param {HTMLElement} host Visual editor pane.
 * @returns {Function} Release pending requests and WebGL resources on tab switch.
 */
export function showPhysics(tab,host){
    const root=el('div','ph-editor')
    const tools=el('div','row ph-tools'),stage=el('div','ph-stage')
    const v=tab.ph={tab,index:-1,group:'bodies',grid:true,links:true,showPath:false,
        backend:'shared',time:0,...tab.physicsOptions}
    v.current=()=>tab.ph===v&&S.tab===tab&&root.isConnected&&tab.mode!=='source'
    const view=viewport(v,stage)
    const timeline=clock(v,stage)
    const sample=sampler(v,stage)
    Object.assign(v,{seek:timeline.seek,pause:timeline.pause,play:timeline.play,refresh:timeline.refresh,
        draw:view.draw,home:view.home,preview:sample.preview})
    const side=btn('PanelLeft',tr('物理层级','Physics hierarchy'),()=>act.side('hierarchy',true))
    const body=btn('Plus',tr('添加刚体','Add rigid body'),()=>addBody(v),tr('刚体','Body'),'solid',14)
    const link=btn('Link2',tr('添加关节','Add joint'),()=>addJoint(v),tr('关节','Joints'),'solid',14)
    const cameraReset=btn('Scan',tr('全景视图','Fit view'),()=>v.home())
    const info=btn('PanelRight',tr('物理属性','Physics properties'),()=>act.inspect('auto',true))
    const skinButton=btn('Orbit',tr('蒙皮预览','Preview skin'),()=>skin(v),tr('蒙皮','Skin'),'solid',14)
    const push=btn('Zap',tr('冲量试验','Impulse test'),()=>throwBody(v),tr('冲量','Impulse'),'solid',14)
    const backend=options(demo?[['shared',tr('跨平台','Portable')]]:[['shared',tr('跨平台','Portable')],['jolt','Jolt']],v.backend)
    backend.className=''
    backend.setAttribute('aria-label',tr('物理求解器','Physics solver'))
    backend.disabled=demo
    backend.onchange=guard(()=>{
        v.backend=backend.value
        return v.preview(v.push)
    })
    function toggle(name,title,key){
        const button=btn(name,title,()=>{
            v[key]=!v[key]
            button.setAttribute('aria-pressed',v[key])
            view.draw()
        })
        button.setAttribute('aria-pressed',v[key])
        return button
    }
    const config=btn('SlidersHorizontal',tr('模拟与模型设置','Simulation and model'),()=>{v.select('world',-1);act.inspect('auto',true)})
    tools.append(side,config,body,link,backend,push,skinButton,el('div','fill'),toggle('Grid3x3',tr('显示地面','Show floor'),'grid'),
        toggle('Target',tr('显示关节','Show joints'),'links'),toggle('Route',tr('显示运动轨迹','Show trajectories'),'showPath'),cameraReset,info)
    const children=[tools,stage,timeline.box]
    root.append(...children);host.replaceChildren(root)
    function refreshUI(){
        S.asset=null
        push.disabled=v.group!=='bodies'||!current(v)||(current(v).mode??'dynamic')!=='dynamic'
        skinButton.hidden=!v.data.model
        skinButton.disabled=!v.data.bodies.some(b=>b.bone)
        body.disabled=!tab.editable||v.data.bodies.length>=128
        link.disabled=!tab.editable||v.data.joints.length>=256||v.data.bodies.length<2
        act.refreshTree()
        act.inspect()
    }
    v.select=(group,index)=>{
        if(!v.current()||!v.data)return
        v.pause()
        v.group=group
        v.index=index
        refreshUI()
        v.refresh()
    }
    v.change=fn=>{
        if(!v.current()||!v.data||textOf(tab)!==v.source)throw Error(tr('物理资产已更改，请重试','Physics asset changed. Try again.'))
        if(!tab.editable)throw Error(tr('资产只读','Read-only asset'))
        v.pause()
        const next=structuredClone(v.data)
        let selection,text
        try{
            selection=fn(next[v.group]?.[v.index],next)
            text=encodePhysics(next)
        }catch(error){
            refreshUI()
            throw error
        }
        if(text===v.source)return
        if(Array.isArray(selection))[v.group,v.index]=selection
        change(tab,{changes:{from:0,to:tab.cm.doc.length,insert:text},userEvent:'physics',
            annotations:isolateHistory.of('full')})
        load()
    }
    function load(){
        if(!v.current())return
        changed.cancel();v.pause();sample.cancel();view.reset()
        const prior=v.data?.model
        v.source=textOf(tab)
        try{v.data=readPhysics(v.source)}
        catch(error){
            v.data=null
            const hint=blank('CircleAlert',tr('物理资产无法读取','Unable to read physics asset'),error.message)
            hint.append(btn('CodeXml',tr('修复物理资产','Repair physics asset'),()=>act.open(tab.path,'source'),tr('查看源码','View source'),'solid'))
            root.replaceChildren(hint)
            act.refreshTree()
            act.drawInspector()
            return
        }
        if(prior!==v.data.model){v.skeleton=null;v.clip=''}
        if(!tools.isConnected)root.replaceChildren(...children)
        if(v.group==='bodies'&&v.index<0)v.index=v.data.bodies.findIndex(b=>(b.mode??'dynamic')==='dynamic')
        if(!family(v)?.length){v.group='world';v.index=-1}
        else v.index=clamp(v.index,0,family(v).length-1)
        v.camera??=camera(v.data,-1,null,stage.clientWidth,stage.clientHeight)
        refreshUI()
        v.preview()
    }
    const changed=v.changed=debounce(guard(load),110)
    guard(load)()
    return ()=>{
        tab.physicsOptions={group:v.group,index:v.index,camera:v.camera,grid:v.grid,backend:v.backend,
            links:v.links,showPath:v.showPath}
        changed.cancel();timeline.close();sample.cancel();view.close()
        if(tab.ph===v)delete tab.ph
    }
}
on('change',t=>t.ph?.changed())
