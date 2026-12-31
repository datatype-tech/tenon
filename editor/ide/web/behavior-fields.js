import {tr,act,el,span,btn,guard} from './core.js'
import {operations,groups,actions,inputs,channels} from './behavior-data.js'
import {tests} from './logic-data.js'
import {signal,sources} from './ability-data.js'
import {find,parent,update,move,remove,renameKey,freeKey} from './behavior-edit.js'
import {behaviorDebug} from './logic-debug.js'

const list=keys=>keys.map(k=>[k,k])
const number=(min=-1e6,max=1e6,step='any')=>({min,max,step})
const options=(v,box)=>{
    function field(label,key,value,type,apply,readonly=false){
        const line=el('label','row logic-field')
        const choices=Array.isArray(type),control=el(choices?'select':'input','fill')
        control.id='ai-'+key
        control.setAttribute('aria-label',label)
        if(choices)for(const [k,title] of type)control.append(new Option(title,k))
        else if(type)Object.assign(control,{type:'number',required:true,...type})
        else control.spellcheck=false
        control.value=value
        control.disabled=!v.tab.editable&&!readonly
        control.onkeydown=e=>{
            if(e.key==='Enter'&&!choices){e.preventDefault();control.blur()}
            if(e.key==='Escape'){e.stopPropagation();control.value=value;control.blur()}
        }
        control.onchange=guard(()=>{
            try{
                if(!control.checkValidity())throw Error(tr('请检查','Check the range for ')+label+tr('的取值范围','.'))
                apply(control.type==='number'?control.valueAsNumber:control.value.trim())
            }catch(e){control.value=value;throw e}
        })
        line.append(span(label,'sub'),control)
        box.append(line)
        return control
    }
    return field
}

function blackboard(root,v,group){
    const doc=v.data,keys=Object.keys(doc.blackboard)
    const box=group(root,'Database',tr('黑板','Blackboard'),String(keys.length))
    const field=options(v,box)
    const key=v.key=keys.includes(v.key)?v.key:keys[0]
    const select=k=>{v.tab.selectedAIKey=v.key=k;act.drawInspector()}
    const add=btn('Plus',tr('新增黑板键','New blackboard key'),()=>{
        const name=freeKey(doc)
        v.commit(d=>{d.blackboard[name]=0})
        select(name)
    },tr('新增键','New key'),'solid',14)
    add.disabled=!v.tab.editable
    box.append(add)
    if(!key)return
    field(tr('黑板键','Blackboard key'),'variable',key,list(keys),select,true)
    field(tr('改名','Rename'),'rename',key,null,to=>{
        v.commit(d=>renameKey(d,key,to))
        select(to)
    })
    field(tr('初始值','Initial value'),'initial',doc.blackboard[key],number(),value=>v.commit(d=>{d.blackboard[key]=value}))
    const source=Object.hasOwn(doc.inputs??{},key)?doc.inputs[key]:''
    const data=signal(source)
    const kind=data?'ability':source.startsWith('logic.')?'logic':source
    const types=[['',tr('无','None')],...list(inputs),['logic',tr('逻辑图变量','Graph variable')],['ability',tr('技能状态','Ability state')]]
    field(tr('自动输入','Automatic input'),'input',kind,types,value=>v.commit(d=>{
        const entries=new Map(Object.entries(d.inputs??{}))
        if(value)entries.set(key,value==='logic'?'logic.'+key:value==='ability'?'ability.attribute.'+key:value)
        else entries.delete(key)
        d.inputs=Object.fromEntries(entries)
    }))
    if(data){
        const update=(type,name)=>v.commit(d=>{d.inputs[key]='ability.'+type+'.'+name})
        field(tr('状态类型','State type'),'ability-kind',data.kind,list(Object.keys(sources)),to=>update(to,data.key))
        field(tr('来源名称','Source name'),'ability-key',data.key,null,to=>update(data.kind,to))
    }
    if(kind==='logic')field(tr('逻辑变量','Logic variable'),'logic',source.slice(6),null,to=>v.commit(d=>{d.inputs[key]='logic.'+to}))
    const drop=btn('Trash2',tr('删除未使用的黑板键','Delete unused key'),()=>v.commit(d=>{
        if(d.nodes.some(n=>n.key===key||n.source===key)||d.bindings?.some(b=>b.key===key))
            throw Error(tr('该键仍有节点或实体引用','A node or entity still references this key'))
        delete d.blackboard[key]
        if(d.inputs)delete d.inputs[key]
    }),tr('删除键','Delete key'),'danger',14)
    drop.disabled=!v.tab.editable
    box.append(drop)
    const out=group(root,'Link',tr('实体绑定','Entity bindings'),key)
    const entry=options(v,out)
    const entity=entry(tr('实体名','Entity name'),'entity','',null,()=>{})
    const channel=entry(tr('属性','Properties'),'channel','x',list(channels),()=>{})
    const bind=btn('Plus',tr('绑定当前黑板键','Bind this blackboard key'),()=>v.commit(d=>{
        (d.bindings??=[]).push({key,entity:entity.value.trim(),field:channel.value})
    }),tr('添加绑定','Add binding'),'solid',14)
    bind.disabled=!v.tab.editable
    out.append(bind)
    for(const [i,b] of (doc.bindings??[]).entries()){
        if(b.key!==key)continue
        const row=el('div','ai-board-row row')
        const remove=btn('Trash2',tr('移除绑定 ','Remove binding ')+b.entity+'.'+b.field,()=>v.commit(d=>{d.bindings.splice(i,1)}),'','tiny',13)
        remove.disabled=!v.tab.editable
        row.append(span(b.entity+'.'+b.field,'mono truncate fill'),remove)
        out.append(row)
    }
}

function properties(root,v,n,group){
    const doc=v.data,keys=Object.keys(doc.blackboard)
    const box=group(root,'ListTree',tr('节点','Node'),String(doc.nodes.length)),field=options(v,box)
    const edit=patch=>v.commit(d=>update(d,n.id,patch))
    field(tr('定位','Locate'),'select',n.id,doc.nodes.map(o=>[o.id,o.id+' · '+operations[o.op]]),id=>v.select(id,true),true)
    field(tr('编号','ID'),'id',n.id,null,id=>{edit({id});act.renamePoint('ai.'+n.id,'ai.'+id)})
    if(Object.hasOwn(groups,n.op))field(tr('策略','Policy'),'op',n.op,Object.entries(groups),op=>edit({op}))
    else if(!n.children)field(tr('动作','Action'),'op',n.op,Object.entries(actions),op=>v.commit(d=>{
        const id=n.id,k=keys.find(key=>op==='test'||!Object.hasOwn(d.inputs??{},key))??freeKey(d)
        const next={id,op}
        if(op==='wait')next.ticks=30
        else if(op!=='task'){
            if(!Object.hasOwn(d.blackboard,k))d.blackboard[k]=0
            Object.assign(next,{key:k,value:0})
            if(op==='test')next.test='gt'
            if(op==='seek')next.speed=1
        }
        d.nodes[d.nodes.findIndex(row=>row.id===id)]=next
        return id
    }))
    if(Object.hasOwn(groups,n.op))field(tr('执行','Execution'),'reactive',n.reactive?'1':'0',[['0',tr('断点续行','Resume')],['1',tr('每帧重查','Check every frame')]],
        value=>edit({reactive:value==='1'}))
    if(n.ticks)field(tr('帧数','Frames'),'ticks',n.ticks,number(1,36000,1),ticks=>edit({ticks}))
    if(n.count)field(tr('次数','Count'),'count',n.count,number(1,36000,1),count=>edit({count}))
    if(n.key){
        const allowed=keys.filter(k=>n.op==='test'||!Object.hasOwn(doc.inputs??{},k))
        field(tr('黑板键','Blackboard key'),'key',n.key,list(allowed),key=>edit({key}))
        if(n.test)field(tr('比较','Compare'),'test',n.test,Object.entries(tests),test=>edit({test}))
        field(tr('来源','Source'),'source',n.source??'',[['',tr('常量','Constant')],...list(keys)],source=>
            edit(source?{value:undefined,source}:{source:undefined,value:0}))
        if(!n.source)field(tr('数值','Value'),'value',n.value,number(),value=>edit({value}))
        if(n.speed)field(tr('速度 / 秒','Speed / s'),'speed',n.speed,number(1e-6),speed=>edit({speed}))
    }
    if(n.op==='task')box.append(span(tr('脚本在 Game.step 里读取 pending()，完成后用 reply(request(), 成功与否) 应答。','Read pending() in Game.step. When done, call reply(request(), success).'),'small muted'))
    const p=parent(doc,n.id),at=p?.children.indexOf(n.id)
    if(p&&p.children.length>1){
        const targets=doc.nodes.filter(o=>Object.hasOwn(groups,o.op)&&o.id!==n.id)
        field(tr('父节点','Parent node'),'parent',p.id,list(targets.map(o=>o.id)),to=>v.commit(d=>move(d,n.id,to)))
    }
    const row=el('div','row')
    if(p)for(const [delta,icon,title] of [[-1,'ChevronUp',tr('上移','Move up')],[1,'ChevronDown',tr('下移','Move down')]]){
        const item=btn(icon,title,()=>v.commit(d=>move(d,n.id,p.id,at+delta)),title,'solid',13)
        item.disabled=!v.tab.editable||!p.children[at+delta]
        row.append(item)
    }
    const del=btn('Trash2',tr('删除节点并保留子节点','Delete node and keep children'),()=>{
        v.commit(d=>remove(d,n.id))
        act.renamePoint('ai.'+n.id,'')
    },tr('删除','Delete'),'danger',13)
    del.disabled=!v.tab.editable
    row.append(del)
    box.append(row)
    behaviorDebug.probeFields(root,v,n,group)
}

export function behaviorFields(root,v,group,heading){
    const n=find(v.data,v.selected)
    heading(root,'ListTree',v.showBoard?tr('黑板与绑定','Blackboard and bindings'):n.id,v.showBoard?tr('输入与实体局部属性','Inputs and local entity fields'):operations[n.op])
    if(v.showBoard)blackboard(root,v,group)
    else properties(root,v,n,group)
    if(v.trace?.outputs.size){
        const box=group(root,'Activity',tr('模拟输出','Simulation output'),tr('帧 ','Frame ')+v.trace.tick)
        for(const [name,value] of v.trace.outputs)box.append(span(name+' = '+value,'mono truncate small'))
    }
}
