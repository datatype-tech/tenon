import {tr} from './project-language.js'
import {checkedJSON} from './json-data.js'
import {signal} from './ability-data.js'
import {buttons,axes,tests} from './logic-data.js'

export const path='assets/tenon.behavior.json'
export const groups={selector:tr('优先选择','Selector'),sequence:tr('顺序执行','Sequence')}
export const decorators={invert:tr('反转','Invert'),cooldown:tr('冷却','Cooldown'),repeat:tr('重复','Repeat')}
export const actions={test:tr('判断','Condition'),set:tr('设置','Set'),add:tr('累加','Add'),seek:tr('趋近目标','Seek'),wait:tr('等待','Wait'),task:tr('脚本任务','Script task')}
export const operations={...groups,...decorators,...actions}
export const status=[tr('失败','Failure'),tr('成功','Success'),tr('运行中','Running')]
export const inputs=[...buttons,...axes,'tick','ui']
export const channels=['x','y','z','visible']
const options={selector:['children','reactive'],sequence:['children','reactive'],invert:['children'],
    cooldown:['children','ticks'],repeat:['children','count'],task:[],wait:['ticks'],
    test:['key','test','value','source'],seek:['key','value','source','speed'],
    set:['key','value','source'],add:['key','value','source']}
const record=r=>r&&typeof r==='object'&&!Array.isArray(r)
export const name=k=>typeof k==='string'&&/^[a-zA-Z_][a-zA-Z0-9_]{0,63}$/.test(k)
const bounded=v=>Number.isFinite(v)&&Math.abs(v)<=1e6
const has=(obj,k)=>typeof k==='string'&&Object.hasOwn(obj,k)
const validSource=k=>inputs.includes(k)||!!signal(k)||typeof k==='string'&&k.startsWith('logic.')&&name(k.slice(6))

function check(n,board,sensors,fail){
    if(!record(n)||!name(n.id))fail(tr('请使用 1 到 64 位英文、数字或下划线，且不能以数字开头','Use 1–64 letters, digits or underscores. Start with a letter or underscore.'))
    if(!has(options,n.op))fail(tr('未知节点类型','Unknown node type'))
    const fields=options[n.op]
    if(Object.keys(n).some(k=>!['id','op',...fields].includes(k)))fail(tr('节点包含不适用的字段','Unsupported fields for this node'))
    if('reactive' in n&&typeof n.reactive!=='boolean')fail(tr('reactive 应为布尔值','reactive must be a boolean'))
    if(fields.includes('children')){
        const max=has(groups,n.op)?255:1
        if(!Array.isArray(n.children)||!n.children.length||n.children.length>max||!n.children.every(name))
            fail(max===1?tr('需要一个子节点','One child required'):tr('需要 1 至 255 个子节点','Expected 1 to 255 children'))
    }
    for(const k of ['count','ticks'])if(fields.includes(k)&&(!Number.isInteger(n[k])||n[k]<1||n[k]>36000))
        fail(tr('次数或帧数应为 1 到 36000 的整数','Use an integer from 1 to 36000 for counts or frames'))
    if(!fields.includes('key'))return
    if(!has(board,n.key))fail(tr('未知黑板键','Unknown blackboard key'))
    if(has(sensors,n.key)&&n.op!=='test')fail(tr('输入键仅供读取','Input keys are read-only'))
    if(('source' in n)===('value' in n))fail(tr('请选择一个来源或一个数值','Select either a source or a value'))
    if('source' in n&&!has(board,n.source))fail(tr('未知来源键','Unknown source key'))
    if('value' in n&&!bounded(n.value))fail(tr('数值超出 ±1000000','Value exceeds ±1,000,000'))
    if(n.op==='test'&&!has(tests,n.test))fail(tr('未知比较操作','Unknown comparison'))
    if(n.op==='seek'&&(!bounded(n.speed)||n.speed<1e-6))fail(tr('速度应为 0.000001 到 1000000','Speed must be between 0.000001 and 1,000,000'))
}

/** Validate one bounded tree, including cycles detached from the root. */
export function parseBehavior(text){
    if(new TextEncoder().encode(text).length>131072)throw Error(tr('行为树不得超过 128 KiB','Behavior trees are limited to 128 KiB'))
    const doc=checkedJSON(text,tr('行为树','Behavior tree'))
    if(!record(doc)||doc.version!==1||!name(doc.root)||!record(doc.blackboard)||!Array.isArray(doc.nodes)
        ||Object.keys(doc).some(k=>!['version','root','blackboard','inputs','bindings','nodes'].includes(k)))
        throw Error(tr('需要 version 1、根节点、黑板与节点列表','Expected version 1, root, blackboard and nodes'))
    const {nodes,blackboard:board,inputs:sensors={},bindings=[]}=doc
    if(Object.keys(board).length>128||Object.entries(board).some(([k,v])=>!name(k)||!bounded(v)))
        throw Error(tr('黑板最多 128 个有效键，值在 ±1000000 内','Use up to 128 valid blackboard keys with values within ±1,000,000'))
    if(!record(sensors)||Object.entries(sensors).some(([k,v])=>!has(board,k)||!validSource(v)))
        throw Error(tr('请检查黑板键、输入指令、逻辑变量或技能来源','Check the blackboard key, command, logic variable or ability source'))
    if(!Array.isArray(bindings)||bindings.length>128)throw Error(tr('最多 128 项绑定','Up to 128 bindings'))
    const outputs=new Set()
    for(const item of bindings){
        if(!record(item)||Object.keys(item).length!==3||!has(board,item.key)
            ||!name(item.entity)||!channels.includes(item.field))throw Error(tr('请检查绑定的实体名、黑板键和属性','Check the entity, blackboard key and property'))
        const address=item.entity+'.'+item.field
        if(outputs.has(address))throw Error(tr('重复绑定 ','Duplicate binding ')+address)
        outputs.add(address)
    }
    if(!nodes.length||nodes.length>256)throw Error(tr('需要 1 至 256 个节点','Expected 1 to 256 nodes'))
    const ids=new Map(),parents=new Map()
    function fail(i,reason){
        const offset=[...text.matchAll(/"id"\s*:/g)][i]?.index??0
        const key=name(nodes[i]?.id)?nodes[i].id:tr('第 '+(i+1)+' 项','Entry '+(i+1))
        throw Object.assign(Error(key+' · '+reason),{offset})
    }
    nodes.forEach((n,i)=>{
        check(n,board,sensors,reason=>fail(i,reason))
        if(ids.has(n.id))fail(i,tr('编号重复','Duplicate ID'))
        ids.set(n.id,i)
    })
    nodes.forEach((n,i)=>{
        for(const child of n.children??[]){
            if(!ids.has(child)||parents.has(child))fail(i,tr('无效或重复的子节点 ','Invalid or duplicate child ')+child)
            parents.set(child,n.id)
        }
    })
    if(!ids.has(doc.root)||parents.has(doc.root))throw Error(tr('根节点无效','Invalid root node'))
    for(const [id,i] of ids){
        let depth=1,p=id
        while(p!==doc.root){
            p=parents.get(p)
            if(!p||++depth>32)fail(i,tr('节点未连接、存在循环或超过 32 层','Check for disconnected nodes, cycles or depth over 32'))
        }
    }
    return doc
}

export function encodeBehavior(doc){
    const text=JSON.stringify(doc,null,2)+'\n'
    parseBehavior(text)
    return text
}

export function starter(){
    return {version:1,root:'Choose',blackboard:{alert:0,x:-1,home:0},inputs:{alert:'fire'},bindings:[],nodes:[
        {id:'Choose',op:'selector',reactive:true,children:['Respond','Patrol']},
        {id:'Respond',op:'sequence',reactive:true,children:['Alert','Return']},
        {id:'Alert',op:'test',key:'alert',test:'gt',value:0},
        {id:'Return',op:'seek',key:'x',source:'home',speed:6},
        {id:'Patrol',op:'sequence',children:['East','Rest','West']},
        {id:'East',op:'seek',key:'x',value:1,speed:2},
        {id:'Rest',op:'wait',ticks:30},
        {id:'West',op:'seek',key:'x',value:-1,speed:2}
    ]}
}
