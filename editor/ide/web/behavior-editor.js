import {tr,act,state as S,createAsset,on,el,span,btn,debounce,blank,file,textOf} from './core.js'
import {change} from './editor.js'
import {isolateHistory} from './vendor.js'
import {path,operations,groups,starter,parseBehavior,encodeBehavior,status} from './behavior-data.js'
import {insert} from './behavior-edit.js'
import {treeView} from './behavior-canvas.js'
import {behaviorDebug} from './logic-debug.js'
import {actor} from './behavior-sim.js'

export async function openBehavior(){
    if(!file(path)){
        await createAsset({path,text:encodeBehavior(starter()),folder:false})
        await act.refresh()
    }
    await act.open(path,'visual')
}

export function showBehavior(tab,host){
    const root=el('div','logic-editor stack')
    const tools=el('div','logic-tools row'),stage=el('div','ai-stage fill')
    const outputs=el('div','ai-outputs row'),footer=el('div','logic-footer row')
    const hint=span('','logic-hint truncate'),tasks=el('div','ai-tasks row')
    const v={tab,select,commit,displaySample,selected:tab.selectedAI,key:tab.selectedAIKey}
    const board=treeView(stage,v)
    const current=()=>tab===S.tab&&tab.behavior===v&&root.isConnected
    const changed=debounce(refresh,80)
    const kind=el('select'),input=el('select'),amount=el('input')
    kind.setAttribute('aria-label',tr('行为节点类型','Behavior node type'))
    input.setAttribute('aria-label',tr('模拟传感器','Simulated sensor'))
    amount.type='number';amount.min=-1e6;amount.max=1e6;amount.step='any'
    amount.setAttribute('aria-label',tr('传感器数值','Sensor value'))
    amount.value=1;amount.required=true
    input.onchange=()=>{amount.hidden=!input.value}
    for(const [op,title] of Object.entries(operations))kind.append(new Option(title,op))
    kind.value='wait'
    const add=btn('Plus',tr('添加行为节点','Add behavior node'),()=>commit(d=>insert(d,v.selected,kind.value)),tr('添加','Add'),'solid',14)
    const wrap=btn('GitFork',tr('将所选分支放入新组合','Wrap selection in a composite'),()=>commit(d=>insert(d,v.selected,kind.value,true)),tr('包裹','Wrap'),'solid',14)
    add.disabled=kind.disabled=!tab.editable
    kind.onchange=()=>{wrap.hidden=!tab.editable||!Object.hasOwn(groups,kind.value)}
    kind.onchange()
    const reset=btn('RotateCcw',tr('重置行为模拟','Reset behavior simulation'),()=>{restart();paint()},'','tiny',14)
    tools.append(kind,add,wrap,el('i','fill'),btn('Focus',tr('定位所选行为','Frame selected behavior'),()=>board.reveal(v.selected)),
        btn('Database',tr('黑板与绑定','Blackboard and bindings'),()=>{v.showBoard=true;act.inspect('auto',true)},tr('黑板','Blackboard'),'solid',14),
        btn('SlidersHorizontal',tr('行为节点属性','Behavior properties'),()=>{v.showBoard=false;act.inspect('auto',true)},tr('属性','Properties'),'solid',14))
    for(const ok of [true,false])tasks.append(btn(ok?'Check':'X',ok?tr('任务成功','Task succeeds'):tr('任务失败','Task fails'),()=>{
        if(v.sim.reply(v.trace.token,ok))step(1)
    },'','tiny',14))
    footer.append(input,amount,btn('StepForward',tr('模拟行为一帧','Simulate one behavior frame'),()=>step(1),tr('单步','Step'),'solid',14),
        btn(null,tr('模拟行为 60 帧 · 持续输入','Simulate 60 behavior frames · Continuous input'),()=>step(60),'+60','solid'),reset,tasks,hint)
    function displaySample(inspect=false){
        if(!current()||!v.data)return
        v.live=behaviorDebug.sample(v)
        const sim=v.trace
        hint.textContent=v.live?tr('试玩 #','Play #')+v.live.tick+' · '+v.live.values.node:
            sim?tr('帧 ','Frame ')+sim.tick+' · '+(sim.pending?tr('等待 ','Wait ')+sim.pending:status[sim.result]):
            tr('按序执行 · 拖入组合节点可移动分支','Runs in order · Drop a branch onto a composite to move it')
        hint.title=hint.textContent
        tasks.hidden=!sim?.pending
        board.highlight()
        if(v.live||inspect)readings()
        if(inspect)act.drawInspector()
        else v.renderObservation?.()
    }
    function readings(){
        outputs.replaceChildren(span(v.live?tr('试玩黑板','Play blackboard'):v.trace?tr('模拟黑板','Simulation blackboard'):tr('初始黑板','Initial blackboard'),'muted'))
        for(const [k,initial] of Object.entries(v.data.blackboard)){
            const val=v.live?v.live.values['var.'+k]:(v.trace?.board.get(k)??initial)
            outputs.append(span(k,'sub'),span(val==null?'…':String(+val.toPrecision(7)),'mono'))
        }
    }
    function paint(){
        displaySample()
        if(!v.live)readings()
        S.asset=null
        act.inspect()
    }
    function select(id,focus=false){
        tab.selectedAI=v.selected=id
        v.showBoard=false
        v.renderObservation=null
        paint()
        if(focus)board.reveal(id)
    }
    function commit(fn){
        if(!current()||textOf(tab)!==v.source)throw Error(tr('行为树源码已更改，请重试','Behavior source changed. Try again.'))
        if(!tab.editable)throw Error(tr('只读行为树','Read-only behavior tree'))
        const doc=structuredClone(v.data)
        const id=fn(doc),text=encodeBehavior(doc)
        if(text===v.source)return
        change(tab,{changes:{from:0,to:tab.cm.doc.length,insert:text},userEvent:'behavior',
            annotations:isolateHistory.of('full')})
        if(id)v.selected=id
        refresh()
        if(id)board.reveal(id)
    }
    function restart(){
        v.sim=actor(v.data)
        v.trace=null
    }
    function step(count){
        if(!amount.hidden&&!amount.reportValidity())return
        const raw=input.value?{[input.value]:amount.valueAsNumber}:{}
        for(let i=0;i<count;i++)v.trace=v.sim.step(raw)
        paint()
    }
    function refresh(){
        if(!current())return
        changed.cancel()
        v.source=textOf(tab)
        try{v.data=parseBehavior(v.source)}
        catch(error){
            v.data=null
            const alert=blank('CircleAlert',tr('无法打开行为树','Unable to open behavior tree'),error.message)
            alert.append(btn('CodeXml',tr('修复源码','Fix source'),()=>act.open(path,'source'),tr('查看源码','View source'),'solid',14))
            root.replaceChildren(alert)
            act.drawInspector()
            return
        }
        if(!stage.isConnected)root.replaceChildren(tools,stage,outputs,footer)
        const prev=input.value
        input.replaceChildren(new Option(tr('无输入','No input'),''))
        for(const key of new Set(Object.values(v.data.inputs??{})))if(key!=='tick')input.append(new Option(key,key))
        if([...input.options].some(o=>o.value===prev))input.value=prev
        input.onchange()
        if(!v.data.nodes.some(n=>n.id===v.selected))v.selected=v.data.root
        tab.selectedAI=v.selected
        v.renderObservation=null
        restart()
        board.draw()
        paint()
    }
    tab.behavior=Object.assign(v,{changed})
    host.replaceChildren(root)
    refresh()
    return ()=>{
        changed.cancel()
        if(tab.behavior===v)delete tab.behavior
    }
}
on('change',tab=>tab.behavior?.changed())
