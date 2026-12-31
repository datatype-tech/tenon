import {tr,act,state as S,createAsset,on,guard,el,span,btn,debounce,blank,file,textOf} from './core.js'
import {change} from './editor.js'
import {isolateHistory} from './vendor.js'
import {path,events,buttons,axes,starter,encodeLogic,parseLogic} from './logic-data.js'
import {update,insert,createFunction,members,arrange} from './logic-edit.js'
import {scopes,removeFunction} from './logic-scope.js'
import {wirePatch} from './logic-wire-edit.js'
import {simulator} from './logic-sim.js'
import {LogicHistory} from './logic-history.js'
import {reviewPanel} from './logic-review.js'
import {sample,nodeMode} from './logic-debug.js'
import {canvas} from './logic-canvas.js'

export async function openLogic(){
    if(!file(path)){
        await createAsset({path,text:encodeLogic(starter()),folder:false})
        await act.refresh()
    }
    await act.open(path,'visual')
}

export function showLogic(tab,host){
    const root=el('div','logic-editor stack')
    const tools=el('div','logic-tools row'),stage=el('div','logic-stage fill')
    const footer=el('div','logic-footer row'),hint=span('','logic-hint truncate')
    const zoom=span('','small mono')
    const v={tab,zoom,select,edit,link,connect,nodeMode,displaySample,selected:tab.logicSelected}
    const first=!tab.logicCamera
    const board=canvas(stage,v)
    const replay=reviewPanel(v,board,paint)
    const current=()=>tab===S.tab&&tab.logic===v&&root.isConnected
    const changed=debounce(refresh,80)
    const kind=el('select'),trigger=el('select'),amount=el('input')
    kind.setAttribute('aria-label',tr('新增节点类型','Node type'))
    trigger.setAttribute('aria-label',tr('模拟输入','Simulated input'))
    amount.type='number';amount.setAttribute('aria-label',tr('输入数值','Input value'))
    amount.value=1;amount.required=true
    trigger.append(new Option(tr('无输入','No input'),''))
    for(const key of [...buttons,...axes,'ui'])trigger.append(new Option(events[key]||key,key))
    trigger.onchange=()=>{
        const ui=trigger.value==='ui'
        amount.hidden=!ui&&!axes.includes(trigger.value)
        amount.min=ui?1:-1;amount.max=ui?255:1;amount.step=ui?1:.01
        amount.value=1
    }
    trigger.onchange()
    const graphs=scopes(v,kind,board)
    const create=btn('SquareFunction',tr('新建函数','New function'),()=>commit(createFunction),tr('函数','Function'),'solid',14)
    const add=btn('Plus',tr('添加节点','Add node'),()=>{
        const item=commit(nodes=>insert(nodes,kind.value,v.port,board.center(),v.scope))
        if(item)board.reveal(item.id)
    },tr('添加','Add'),'solid',14)
    const layout=btn('Network',tr('自动排列当前图','Arrange this graph'),()=>{
        commit(nodes=>{
            arrange(nodes,v.scope)
            return nodes.find(n=>n.id===v.selected)
        })
        board.focus()
    })
    layout.disabled=create.disabled=add.disabled=kind.disabled=!tab.editable
    const reset=btn('RotateCcw',tr('重置模拟','Reset simulation'),()=>{restart();paint()},'','tiny',14)
    tools.append(kind,add,create,el('i','sep'),btn('ZoomOut',tr('缩小','Zoom out'),()=>board.zoom(.8),'','tiny',15),zoom,
        btn('ZoomIn',tr('放大','Zoom in'),()=>board.zoom(1.25),'','tiny',15),
        btn('Focus',tr('显示全部节点','Fit all nodes'),()=>board.focus()),layout,el('i','fill'),
        btn('SlidersHorizontal',tr('节点属性','Node properties'),()=>act.inspect('auto',true),tr('属性','Properties'),'solid',14))
    footer.append(trigger,amount,btn('StepForward',tr('模拟一帧','Simulate one frame'),()=>step(1),tr('单步','Step'),'solid',14),
        btn(null,tr('模拟 60 帧 · 输入只在第一帧触发','Simulate 60 frames · Trigger input on the first frame only'),()=>step(60),'+60','solid'),
        reset,replay.toggle,el('i','sep'),hint)
    function displaySample(inspect=false){
        if(!current()||!v.data)return
        v.live=sample(v)
        const sim=v.trace
        hint.textContent=v.port?.edge==='data'?v.port.id+tr(' · 选择高亮的数值端口',' · Choose a highlighted data port'):
            v.port?tr('从 ','Connect from ')+v.port.id+tr(' 连接 · 选择输入端或添加节点',' · Choose an input or add a node'):
            v.review?tr('回看帧 ','Reviewing frame ')+v.review.row.base.tick+tr(' · 模拟至帧 ',' · Simulated to ')+sim.tick:
            sim?tr('帧 ','Frame ')+sim.tick+tr(' · 执行 ',' · Evaluated ')+sim.executed.size+tr(' 个节点',' nodes'):
            v.live?tr('试玩 #','Play #')+v.live.tick+' · '+v.live.values.node:
            v.data.nodes.length?tr('拖动节点布局 · 点击右侧圆点连线','Drag nodes to arrange · Click the right port to connect'):tr('添加事件开始编排','Add an event to start')
        hint.title=hint.textContent
        replay.sync()
        board.highlight()
        if(inspect)act.drawInspector()
        else v.renderObservation?.()
    }
    function paint(){
        displaySample()
        S.asset=null
        act.inspect()
    }
    function select(id,focus=false){
        tab.logicSelected=v.selected=id
        v.port=null
        v.renderObservation=null
        const switched=graphs.show(id)
        paint()
        if(focus&&!switched)board.focus(id)
    }
    function link(id,edge){
        const cancel=v.port?.id===id&&v.port.edge===edge
        select(id)
        if(!cancel)v.port={id,edge}
        paint()
    }
    function connect(id,slot){
        if(slot&&v.port?.edge==='data')return edit(id,wirePatch(v.shown.find(n=>n.id===id),slot,v.port.id))
        if(v.port&&!slot&&v.port.edge!=='data')edit(v.port.id,{[v.port.edge]:id})
        else select(id)
    }
    function commit(fn){
        if(!current()||textOf(tab)!==v.source)throw Error(tr('逻辑源码已更改，请重试','Logic source changed. Try again.'))
        if(!tab.editable)throw Error(tr('只读逻辑图','Read-only logic graph'))
        const doc=structuredClone(v.data)
        const selected=fn(doc.nodes)
        const text=encodeLogic(doc)
        if(text===v.source){select(selected?.id);return}
        change(tab,{changes:{from:0,to:tab.cm.doc.length,insert:text},userEvent:'logic',
            annotations:isolateHistory.of('full')})
        v.selected=selected?.id
        refresh()
        return selected
    }
    function edit(id,patch){
        if(!patch&&v.data.nodes.some(n=>n.id===id&&n.op==='function'))
            return removeFunction(v,id,()=>commit(nodes=>update(nodes,id,null)))
        const selected=commit(nodes=>update(nodes,id,patch))
        if(!patch||patch.id)act.renamePoint('logic.'+id,patch?.id?'logic.'+patch.id:'')
        return selected
    }
    function restart(){
        v.sim=simulator(v.data)
        v.trace=null
        replay.replace(null)
    }
    function step(count){
        if(!amount.hidden&&!amount.reportValidity())return
        const key=trigger.value
        const input=key?{[key]:amount.hidden?1:amount.valueAsNumber}:{}
        const history=new LogicHistory()
        for(let i=0;i<count;i++)v.trace=v.sim.step(i===0?input:{},history)
        replay.replace(history)
        paint()
    }
    function refresh(){
        if(!current())return
        changed.cancel()
        v.source=textOf(tab)
        try{v.data=parseLogic(v.source)}
        catch(error){
            v.data=null
            const alert=blank('CircleAlert',tr('无法打开逻辑图','Unable to open logic graph'),error.message)
            alert.append(btn('CodeXml',tr('修复源码','Fix source'),()=>act.open(path,'source'),tr('查看源码','View source'),'solid',14))
            root.replaceChildren(alert)
            act.drawInspector()
            return
        }
        if(!stage.isConnected)root.replaceChildren(tools,graphs.nav,stage,replay.root,footer)
        if(!v.data.nodes.some(n=>n.id===v.selected))
            v.selected=members(v.data.nodes,tab.logicScope||'')[0]?.id??v.data.nodes[0]?.id
        if(!v.selected)v.scope=''
        restart()
        graphs.show(v.selected,true)
        select(v.selected)
    }
    tab.logic=Object.assign(v,{changed})
    host.replaceChildren(root)
    refresh()
    if(first)requestAnimationFrame(()=>{if(current()&&v.data)board.focus()})
    return ()=>{
        changed.cancel()
        if(tab.logic===v)delete tab.logic
    }
}
on('change',tab=>tab.logic?.changed())
