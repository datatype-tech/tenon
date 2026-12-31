import {tr,el,span,btn,guard,state as S} from './core.js'
import {materialParameter} from './logic-material.js'
import {textureFields} from './logic-surface.js'
import {shared,primitive} from './surface-data.js'
import {pure,split} from './logic-operations.js'
import {valuePins} from './logic-values.js'
import {byName} from './logic-wire-edit.js'
import {calculationFields,producerField} from './logic-value-fields.js'
import {probeFields} from './logic-debug.js'
import {previewButton} from './logic-screen.js'
import {reviewFields} from './logic-review.js'
import {events,operations,tests,axes,buttons,delay,acceptsSource,entry,types,candidates} from './logic-data.js'

import {parameterFields,argumentFields} from './logic-pin-fields.js'
import {references} from './logic-edit.js'

/** Editing a node or an edge commits one isolated history entry in the underlying JSON buffer. */
export function logicFields(root,v,group,heading){
    const n=v.data.nodes.find(row=>row.id===v.selected)
    heading(root,'GitFork',n?.id||tr('游戏逻辑图','Game logic graph'),n?operations[n.op]:tr('选择节点以编辑属性','Select a node to edit'))
    if(v.review)reviewFields(root,v,group)
    const options=group(root,'ListTree',tr('节点','Node'),String(v.data.nodes.length))
    function field(box,label,key,choices,value=n?.[key],callback){
        const line=el('label','row logic-field')
        const control=el(choices?'select':'input','fill')
        control.id='logic-'+key
        control.setAttribute('aria-label',label)
        if(choices){
            for(const [k,title] of choices)control.append(new Option(title,k))
        }else if(key==='value'||key.endsWith('-value')){
            control.type='number'
            const interval=delay(n),ui=n.op==='event'
            control.min=interval||ui?1:-1e6
            control.max=interval?36000:ui?255:1e6
            control.step=interval||ui?1:'any'
            control.required=true
        }else control.spellcheck=false
        const original=value??''
        control.value=original
        if(key==='source')control.placeholder=tr('留空使用数值','Leave blank to use a value')
        control.disabled=!v.tab.editable&&!['select','caller','consumer'].includes(key)
        control.onkeydown=e=>{
            if(e.key==='Enter'&&!choices){e.preventDefault();control.blur()}
            if(e.key==='Escape'){e.stopPropagation();control.value=original;control.blur()}
        }
        control.onchange=guard(()=>{
            try{
                if(!control.checkValidity())throw Error(tr('请检查','Check the range for ')+label+tr('的取值范围','.'))
                const input=control.type==='number'&&control.value!==''?control.valueAsNumber:control.value.trim()
                if(callback)return callback(input)
                v.edit(n.id,{[key]:input===''?undefined:input})
            }catch(e){control.value=original;throw e}
        })
        line.append(span(label,'sub'),control)
        box.append(line)
        return control
    }
    const entries=v.data.nodes.map(row=>[row.id,row.id+' · '+operations[row.op]])
    field(options,tr('定位','Locate'),'select',[['',tr('选择节点','Select node')],...entries],v.selected,id=>v.select(id,true))
    if(n){
        field(options,tr('编号','ID'),'id')
        const cmd=[...axes,...buttons]
        const list=keys=>keys.map(k=>[k,events[k]?events[k]+' · '+k:k])
        if(pure(n))calculationFields(root,v,n,group,field,options)
        else if(n.op==='function'){
            field(options,tr('参数名','Parameter'),'key')
            field(options,tr('输入类型','Input type'),'input',Object.entries(types),n.input||'number')
            field(options,tr('返回类型','Return type'),'output',Object.entries(types),n.output||'number')
            const calls=references(v.data.nodes,n.id)
            if(calls.length)field(options,tr('查看调用','Show calls'),'caller',[['',tr('选择调用处','Choose call site')],...calls.map(c=>[c.id,c.id])],
                '',id=>{if(id)v.select(id,true)})
        }else if(n.op==='call'){
            const available=candidates(v.data.nodes,v.scope)
            field(options,tr('函数','Function'),'key',available.map(f=>[f.id,f.id]))
            field(options,tr('接收变量','Result variable'),'field')
            const fn=available.find(f=>f.id===n.key)
            const label=types[fn.input||'number']+' → '+types[fn.output||'number']
            options.append(btn('SquareFunction',tr('打开函数 · ','Open function · ')+fn.id,()=>v.select(fn.id,true),tr('打开函数 · ','Open function · ')+label,'solid',14))
        }else if(n.op==='event')field(options,tr('事件','Event'),'key',list(Object.keys(events)))
        else if(n.op==='command')field(options,tr('指令','Command'),'key',list(cmd))
        else if(n.op==='surface'||n.op==='variant'||n.op==='texture'){
            function suggest(key,label,accept){
                const input=field(options,label,key)
                const choices=el('datalist')
                choices.id=key==='key'?'logic-surfaces':'logic-materials'
                for(const row of S.scene?.nodes||[]){
                    if(!accept(row))continue
                    const hint=shared(row)?tr('共享材质','Shared material'):row.values.material||row.values.type
                    choices.append(new Option(hint,row.name))
                }
                input.setAttribute('list',choices.id)
                options.append(choices)
            }
            if(n.op==='texture'){
                suggest('key',tr('目标材质','Target material'),shared)
                field(options,tr('贴图槽','Map slot'),'slot',textureFields)
                suggest('field',tr('来源材质','Source material'),shared)
                options.append(span(tr('非零借用同槽的静态或流送贴图，零恢复初始贴图。','Use a nonzero value to borrow the static or streamed map. Zero restores the initial image.'),'small muted'))
            }else if(n.op==='variant'){
                suggest('key',tr('目标物体','Target mesh'),primitive)
                suggest('field',tr('共享材质','Shared material'),shared)
                options.append(span(tr('非零切换，零恢复原材质。','Use a nonzero value to switch, zero to restore.'),'small muted'))
            }else{
                suggest('key',tr('材质或物体','Material or mesh'),row=>shared(row)||primitive(row))
                materialParameter(field,options,v,n)
            }
        }
        else if(!['wait','return','if'].includes(n.op))field(options,['place','show'].includes(n.op)?tr('实体名','Entity name'):tr('变量名','Variable name'),'key')
        if(n.op==='read')field(options,tr('输入','Input'),'field',list([...cmd,'ui','tick']))
        if(n.op==='place')field(options,tr('局部轴','Local axis'),'field',list(['x','y','z']))
        if(n.op==='branch')field(options,tr('比较','Compare'),'test',Object.entries(tests))
        if(acceptsSource(n))producerField(options,v,n,field,valuePins(n,byName(v.data.nodes))[0],'wire')
        if(acceptsSource(n)&&!n.wire)field(options,tr('来源变量','Source variable'),'source')
        if(delay(n))field(options,tr('逻辑帧','Logic frames'),'value')
        else if(n.op==='event'&&n.key==='ui')field(options,tr('动作编号','Action ID'),'value')
        else if(acceptsSource(n)&&!n.source&&!n.wire)field(options,n.op==='call'?tr('实参','Argument'):n.op==='return'?tr('返回值','Return value'):tr('数值','Value'),'value',null,n.value??0)
        if(n.op==='function')parameterFields(root,v,n,group,field)
        if(n.op==='call')argumentFields(root,v,n,group,field)
        const links=group(root,'GitBranch',pure(n)?tr('计算节点','Calculation'):n.op==='return'?tr('函数结束','End of function'):tr('执行连线','Execution links'))
        const targets=[['',tr('结束','End')],...entries.filter((_,i)=>!entry(v.data.nodes[i])&&!pure(v.data.nodes[i])&&v.shown.includes(v.data.nodes[i]))]
        if(!pure(n)&&n.op!=='return')field(links,split(n)?tr('为真','True'):tr('下一个','Next'),'next',targets)
        if(split(n))field(links,tr('为假','False'),'otherwise',targets)
        const remove=btn('Trash2',tr('删除节点并解除连线','Delete node and disconnect'),()=>v.edit(n.id,null),n.op==='function'?tr('删除函数','Delete function'):tr('删除节点','Delete node'),'danger',14)
        remove.disabled=!v.tab.editable
        links.append(remove)
        probeFields(root,v,n,group)
    }
    if(!v.trace||v.review)return
    const trace=group(root,'Activity',tr('模拟结果','Simulation'),tr('第 '+v.trace.tick+' 帧','Frame '+v.trace.tick))
    previewButton(trace,v)
    const active=v.trace.locals.get(v.scope)
    const call=v.trace.calls.get(n?.id)
    if(call)trace.append(span(tr('调用 ','Called ')+call.count+tr(' 次 · ',' times · ')+call.input+' → '+call.output,'small bright'))
    if(v.scope&&!active)trace.append(span(tr('本帧未调用此函数','No calls this frame'),'small muted'))
    for(const [title,rows] of [[tr('局部变量','Local variables'),active??[]],[tr('变量','Variables'),v.trace.registers],[tr('实体','Entity'),v.trace.outputs],[tr('指令','Command'),Object.entries(v.trace.command)]]){
        for(const [key,num] of rows){
            const row=el('div','row')
            row.append(span(title,'small muted'),span(key,'fill mono truncate'),span(num===''?tr('原材质','Original'):String(num),'mono bright truncate'))
            trace.append(row)
        }
    }
    trace.append(span(tr('等待中 ','Pending · ')+v.trace.pending+tr(' 项 · 模拟不会写入场景',' items · Simulation leaves the scene unchanged'),'small muted'))
}
