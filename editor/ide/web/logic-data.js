import {acceptsSource,actions,channels,pure,split} from './logic-operations.js'
import {checkValues,valuePlans} from './logic-values.js'
import {checkParameters} from './logic-parameters.js'
import {surfaceFields,textureFields,nodeRef} from './logic-surface.js'
import {tr} from './project-language.js'
import {checkedJSON} from './json-data.js'

export const path='assets/tenon.logic.json'
export const operations={event:tr('事件','Event'),set:tr('设置变量','Set variable'),add:tr('累加','Add'),multiply:tr('乘法','Multiply'),read:tr('读取输入','Read input'),
    branch:tr('条件分支','Branch'),command:tr('输出指令','Send command'),show:tr('显示实体','Show entity'),place:tr('移动实体','Move entity'),wait:tr('等待','Wait'),
    surface:tr('材质参数','Material parameter'),variant:tr('切换材质','Switch material'),texture:tr('切换贴图','Switch texture'),
    function:tr('函数入口','Function entry'),call:tr('调用函数','Call function'),return:tr('返回结果','Return'),
    math:tr('数值运算','Calculation'),if:tr('开关分支','Boolean branch')}
export const types={number:tr('数值','Number'),bool:tr('开关','Boolean'),axis:tr('摇杆轴','Stick axis')}
export const owner=n=>n?.op==='function'?n.id:n?.scope||''
export const entry=n=>n.op==='event'||n.op==='function'
export const buttons=actions
export const axes=channels
export const events={begin:tr('开始游戏','On start'),tick:tr('每一帧','Every frame'),timer:tr('周期触发','Timer'),ui:tr('界面动作','UI action'),
    jump:tr('跳跃','Jump'),fire:tr('射击','Fire'),dash:tr('冲刺','Dash'),guard:tr('防御','Guard'),pause:tr('暂停','Pause'),start:tr('开始','Start'),reset:tr('重置','Reset'),mute:tr('静音','Mute')}
export const tests={eq:'=',ne:'≠',lt:'<',le:'≤',gt:'>',ge:'≥'}
const keys=['id','op','key','field','slot','test','source','value','next','otherwise','x','y','scope','input','output','params','args','wire','operands']
const record=r=>r&&typeof r==='object'&&!Array.isArray(r)
const name=k=>typeof k==='string'&&/^[a-zA-Z_][a-zA-Z0-9_]{0,63}$/.test(k)
export const delay=n=>n.op==='wait'||n.op==='event'&&n.key==='timer'
export {acceptsSource}
const bytes=text=>new TextEncoder().encode(text).length

function check(n,fail){
    if(!record(n)||!name(n.id))fail(tr('编号应为 1 到 64 位英文、数字或下划线，且不能以数字开头','IDs use 1–64 letters, digits or underscores and cannot start with a digit'))
    const {op,key,field,test,source,value=0}=n
    if(Object.keys(n).some(k=>!keys.includes(k)))fail(tr('含有未知字段','Unknown field'))
    if(typeof op!=='string'||!Object.hasOwn(operations,op))fail(tr('未知的节点类型','Unknown node type'))
    for(const k of ['key','field','slot','test','source','next','otherwise','scope','input','output'])
        if(k in n&&typeof n[k]!=='string')fail(k+tr(' 需要字符串',' must be a string'))
    for(const k of ['x','y','value'])
        if(k in n&&(!Number.isFinite(n[k])||Math.abs(n[k])>(k==='value'?1e6:1e5)))fail(k+tr(' 数值超出范围',' is out of range'))
    if('scope' in n&&(!name(n.scope)||entry(n)||op==='wait'))fail(tr('节点不能位于该函数内','This node cannot be inside the function'))
    if(op!=='function'&&('input' in n||'output' in n))fail(tr('仅函数入口可以定义参数类型','Only a function entry can define parameter types'))
    for(const pin of ['input','output'])if(pin in n&&!Object.hasOwn(types,n[pin]))fail(tr('未知参数类型','Unknown parameter type'))
    checkParameters(n,fail,types,name)
    checkValues(n,fail,name)
    if(op==='call'&&!name(field))fail(tr('请填写接收返回值的变量名','Enter a variable for the result'))
    if(op==='return'&&(!n.scope||n.next))fail(tr('返回节点必须位于函数末尾','Return must be the last node in a function'))
    if(['wait','return','if'].includes(op)&&'key' in n)fail(tr('该节点无需名称','This node does not need a name'))
    if(op!=='branch'&&'test' in n)fail(tr('仅分支节点支持比较条件','Only branches support comparisons'))
    if(!['place','surface','variant','texture','read','call'].includes(op)&&'field' in n)fail(tr('该节点不支持 field','This node does not support field'))
    if((op==='function'||op==='read'||op==='event'&&!['timer','ui'].includes(key))&&'value' in n)fail(tr('该节点无需数值','This node does not need a value'))
    if(!['wait','return','if'].includes(op)&&!name(key))fail(tr('缺少有效名称','A valid name is required'))
    if(source&&(!name(source)||!acceptsSource(n)))fail(tr('无效的变量来源','Invalid variable source'))
    if(op==='event'&&!Object.hasOwn(events,key))fail(tr('未知事件','Unknown event'))
    if(op==='event'&&key==='ui'&&(!Number.isInteger(value)||value<1||value>255))fail(tr('界面动作应为 1 到 255 的整数','UI action must be an integer from 1 to 255'))
    if(delay(n)&&(!Number.isInteger(value)||value<1||value>36000))fail(tr('间隔应为 1 到 36000 的整数','Interval must be an integer from 1 to 36000'))
    if(op==='read'&&![...axes,...buttons,'ui','tick'].includes(field))fail(tr('未知输入','Unknown input'))
    if(op==='command'&&![...axes,...buttons].includes(key))fail(tr('未知指令','Unknown command'))
    if((op==='texture')!==('slot' in n)||op==='texture'&&!textureFields.has(n.slot))
        fail(tr('只有切换贴图节点需要有效的贴图槽','Only texture switches need a valid map slot'))
    if((op==='variant'||op==='texture')&&!name(field))fail(tr('请填写共享材质名','Enter a shared material name'))
    if(op==='surface'&&!surfaceFields.has(field)&&!nodeRef(field))fail(tr('请选择材质参数','Choose a material parameter'))
    if(op==='place'&&!['x','y','z'].includes(field))fail(tr('请选择局部坐标轴','Choose a local axis'))
    if(op==='branch'&&!Object.hasOwn(tests,test))fail(tr('未知条件','Unknown condition'))
    if(!split(n)&&n.otherwise)fail(tr('只有条件分支可以设置假出口','Only branches can have a false output'))
}

/** A new call is valid when the target does not depend on the current scope,
 * even through calls that have not been wired to an execution port yet.
 */
export function candidates(nodes,scope){
    const blocked=new Set()
    if(scope){
        blocked.add(scope)
        const calls=nodes.filter(n=>n.op==='call'&&n.scope)
        let size
        do{
            size=blocked.size
            for(const site of calls)if(blocked.has(site.key))blocked.add(site.scope)
        }while(size!==blocked.size)
    }
    return nodes.filter(n=>n.op==='function'&&!blocked.has(n.id))
}

/** Validate all edges, even unreachable ones. A wait terminates the immediate path. */
export function parseLogic(text){
    if(bytes(text)>131072)throw Error(tr('逻辑图不得超过 128 KiB','Logic graphs are limited to 128 KiB'))
    const doc=checkedJSON(text,tr('逻辑图','Logic graph'))
    if(!record(doc)||doc.version!==1||!Array.isArray(doc.nodes)||Object.keys(doc).length!==2)
        throw Error(tr('逻辑图需要 version 1 和 nodes 数组','Expected version 1 and a nodes array'))
    if(doc.nodes.length>256)throw Error(tr('逻辑图上限为 256 个节点','Up to 256 logic nodes'))
    const ids=new Map(),index=new Map(),active=new Set(),done=new Map(),locals=new Map()
    function fail(n,reason){
        const i=index.get(n),id=typeof n?.id==='string'?n.id:tr('节点 ','Node ')+(i+1)
        const offset=[...text.matchAll(/"id"\s*:/g)][i]?.index??0
        throw Object.assign(Error(id+' · '+reason),{offset})
    }
    for(const [i,n] of doc.nodes.entries()){
        index.set(n,i)
        check(n,msg=>fail(n,msg))
        if(ids.has(n.id))fail(n,tr('编号重复','Duplicate ID'))
        ids.set(n.id,n)
    }
    for(const n of doc.nodes){
        const scope=owner(n)
        if(!scope)continue
        if(ids.get(scope)?.op!=='function')fail(n,tr('找不到所属函数','Parent function not found'))
        if(!locals.has(scope))locals.set(scope,new Set())
        const slots=locals.get(scope)
        if(n.source)slots.add(n.source)
        for(const p of n.params||[])slots.add(p.key)
        for(const p of [...(n.args||[]),...(n.operands||[])])if(p.source)slots.add(p.source)
        if(n.op==='call')slots.add(n.field)
        if(['function','set','add','multiply','read','branch'].includes(n.op))slots.add(n.key)
    }
    const plans=valuePlans(ids,fail)
    const finished=new Set(),calling=new Set()
    function dependency(fn){
        if(finished.has(fn))return
        if(calling.has(fn))fail(fn,tr('函数之间不能递归调用','Recursive calls are unsupported'))
        calling.add(fn)
        for(const n of doc.nodes)if(n.scope===fn.id&&n.op==='call'){
            const target=ids.get(n.key)
            if(target?.op!=='function')fail(n,tr('找不到函数','Function not found'))
            dependency(target)
        }
        calling.delete(fn)
        finished.add(fn)
    }
    for(const n of doc.nodes)if(n.op==='function')dependency(n)
    function visit(n){
        if(done.has(n))return done.get(n)
        if(active.has(n))fail(n,tr('循环需要经过等待节点，函数不能递归','Loops must pass through a Wait node. Recursive calls are unsupported.'))
        active.add(n)
        let cost=0
        for(const key of [n.next,n.otherwise]){
            if(!key)continue
            const target=ids.get(key)
            if(!target||entry(target)||pure(target)||owner(target)!==owner(n))fail(n,tr('执行线必须连到同一张图内的非入口节点','Connect to a non-entry node in the same graph'))
            if(n.op!=='wait')cost=Math.max(cost,visit(target))
        }
        if(n.op==='call'){
            const fn=ids.get(n.key)
            if(fn?.op!=='function'||n.scope===n.key)fail(n,tr('找不到函数或调用了自身','Unknown function or self-call'))
            for(const p of n.args||[])if(!fn.params?.some(q=>q.key===p.key))
                fail(n,tr('找不到参数 ','Unknown parameter ')+p.key)
            cost+=visit(fn)+(n.args?.length||0)
        }
        if(n.op==='function')cost+=locals.get(n.id).size
        if(!pure(n))cost+=plans.get(n).length
        if(++cost>1024)fail(n,tr('单次执行超过 1024 步，请缩短函数或调用链','More than 1,024 steps. Shorten the function or call chain.'))
        active.delete(n)
        done.set(n,cost)
        return cost
    }
    if(ids.size&&!doc.nodes.some(n=>n.op==='event'))throw Error(tr('请至少保留一个事件','Keep at least one event'))
    for(const n of doc.nodes)visit(n)
    return doc
}

export function encodeLogic(doc){
    const text=JSON.stringify(doc,null,2)+'\n'
    parseLogic(text)
    return text
}

export const starter=()=>({version:1,nodes:[
    {id:'Begin',op:'event',key:'begin',next:'Reset',x:0,y:0},
    {id:'Reset',op:'set',key:'jumps',value:0,x:240,y:0},
    {id:'Jump',op:'event',key:'jump',next:'Count',x:0,y:132},
    {id:'Count',op:'add',key:'jumps',value:1,x:240,y:132}
]})
