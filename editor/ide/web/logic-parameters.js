import {tr} from './project-language.js'

const writable=['read','branch','add','set','multiply']
const record=item=>item&&typeof item==='object'&&!Array.isArray(item)

/** Validate each entry before allocating registers or inspecting the target function. */
export function checkParameters(n,fail,types,name){
    const fn=n.op==='function'
    if('params' in n&&!fn||'args' in n&&n.op!=='call')
        fail(tr('该节点不能使用命名参数','Unexpected named inputs'))
    const rows=fn?n.params:n.args
    if(rows===undefined)return
    if(!Array.isArray(rows)||rows.length>7)fail(tr('最多可加 7 个命名参数','Add up to 7 named inputs'))
    const seen=new Set(fn?[n.key]:[])
    const fields=fn?['key','input','value']:['key','source','value','wire']
    for(const row of rows){
        if(!record(row)||Object.keys(row).some(k=>!fields.includes(k)))
            fail(tr('命名参数含无效字段','Invalid named input fields'))
        if(!name(row.key)||seen.has(row.key))fail(tr('参数名无效或重复','Invalid or duplicate parameter'))
        seen.add(row.key)
        if('input' in row&&(typeof row.input!=='string'||!Object.hasOwn(types,row.input)))
            fail(tr('未知参数类型','Unknown parameter type'))
        if('value' in row&&(!Number.isFinite(row.value)||Math.abs(row.value)>1e6))
            fail(tr('实参或默认值超出范围','Argument or default out of range'))
        if(!fn&&(Object.keys(row).length!==2||'source' in row&&!name(row.source)||'wire' in row&&!name(row.wire)))
            fail(tr('每个命名实参选择一个变量、数值或连线','Choose one variable, value or wire per argument'))
    }
}

/** Include variables used only by a nested call in both collision checks and renames. */
function localFields(nodes,fn){
    const out=[]
    for(const row of nodes){
        if(row.scope!==fn.id)continue
        if(row.source)out.push([row,'source'])
        if(row.op==='call')out.push([row,'field'])
        if(writable.includes(row.op))out.push([row,'key'])
        for(const arg of [...(row.args||[]),...(row.operands||[])])if(arg.source)out.push([arg,'source'])
    }
    return out
}

export function newParameter(nodes,fn){
    const used=new Set([fn.key,...(fn.params||[]).map(p=>p.key)])
    for(const [row,field] of localFields(nodes,fn))used.add(row[field])
    let i=2
    while(used.has('input'+i))i++
    return [...(fn.params||[]),{key:'input'+i,input:'number',value:0}]
}

/** A signature edit is committed with its dependent reads, writes and call overrides. */
export function changeParameters(nodes,fn,patch){
    const before=fn.params||[],after='params' in patch?patch.params||[]:before
    const next=new Set([patch.key??fn.key,...after.map(p=>p.key)])
    const fields=localFields(nodes,fn)
    const fail=()=>{throw Error(tr('参数名与已有局部变量重名','Parameter conflicts with a local variable'))}
    if(next.size!==after.length+1)fail()
    const previous=new Set([fn.key,...before.map(p=>p.key)])
    for(const [row,field] of fields)if(!previous.has(row[field])&&next.has(row[field]))fail()
    for(const site of nodes)if(site.op==='call'&&site.key===fn.id)
        for(const arg of site.args||[])fields.push([arg,'key'])
    const added=[...next].filter(k=>!previous.has(k))
    const removed=[...previous].filter(k=>!next.has(k))
    if(removed.length===1&&added.length===1){
        for(const [row,field] of fields)if(row[field]===removed[0])row[field]=added[0]
    }else if(removed.length&&fields.some(([row,field])=>removed.includes(row[field])))
        throw Error(tr('请先移除函数内的引用，并将调用处改回默认值','Remove local references and reset calls to defaults first'))
}

/** Switching a call preserves explicit inputs whose names still exist in the new target. */
export function retarget(nodes,site,key){
    if(!site.args)return
    const params=nodes.find(n=>n.op==='function'&&n.id===key)?.params||[]
    const args=site.args.filter(arg=>params.some(p=>p.key===arg.key))
    if(args.length)site.args=args
    else delete site.args
}
