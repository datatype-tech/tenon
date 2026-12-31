import {tr} from './project-language.js'
/** All offsets are code points emitted by the engine. Construct the entire
 * candidate first. propose() validates it in the renderer before committing. */
import {node,linked,splice,insert,indent,checkName,materialReference} from './structure.js'
import {average,relativeTo} from './affine.js'

const inside=(item,n)=>item.start<=n.start&&n.end<=item.end
const shifted=(n,delta)=>(n.values.pos||[0,0,0]).map((x,i)=>+(x+delta[i]).toFixed(9))
const translate=item=>!['camera','sky','material'].includes(item.values.type)
function check(view,names){
    if(!names.length||names.includes('Game'))throw Error(tr('不能调整场景根实体','Cannot edit the scene root'))
    const items=names.map(name=>node(view,name,true)).sort((a,b)=>a.start-b.start)
    if(items.some((n,i)=>i&&items[i-1].end>n.start))throw Error(tr('无需重复选择子实体','Children are already selected with their parent'))
    for(const n of view.nodes){
        if(linked(view,n.name)&&items.some(item=>inside(item,n)))throw Error(tr('所选分支含预制体，请先解除关联','Unlink prefabs in selected branches first'))
    }
    return items
}
function removal(chars,n){
    const line=indent(chars,n.start)
    return [line.blank?n.start-line.indent.length:n.start,n.end+(line.blank&&chars[n.end]==='\n'?1:0),'']
}
function rewrite(chars,start,end,edits) {
    return splice(chars.slice(start,end),edits.map(([a,b,s])=>[a-start,b-start,s]))
}
function transform(n,values) {
    const edits=[],added=[]
    for(const [field,value] of Object.entries(values)){
        const old=n.values[field]||Array(3).fill(field==='size'?1:0)
        if(value.every((v,i)=>Math.abs(v-old[i])<1e-9))continue
        if(n.spans[field])edits.push([...n.spans[field],value.join(',')])
        else added.push(field+'='+value.join(',')+';')
    }
    if(added.length)edits.push([n.body,n.body,' '+added.join(' ')])
    return edits
}
function block(chars,item,edits){
    const text=rewrite(chars,item.start,item.end,edits)
    const pad=indent(chars,item.start).indent
    return text.split('\n').map(line=>line.startsWith(pad)?line.slice(pad.length):line).join('\n')
}
export function groupable(view,names) {
    const items=names.map(n=>view.entries.get(n))
    return items.length>1&&items.every(n=>n&&n.parent===items[0].parent&&translate(n)&&!linked(view,n.name))
}
export function wrap(view,names,key){
    const items=check(view,names)
    if(!groupable(view,names))throw Error(tr('请在同一父实体下选择多个物件或灯光','Select multiple objects or lights under one parent'))
    checkName(view,key)
    const chars=Array.from(view.text),last=items.at(-1)
    const center=average(items.map(n=>n.values.pos||[0,0,0]))
    const pad=indent(chars,last.start).indent
    const rows=items.map(n=>block(chars,n,transform(n,{pos:shifted(n,center.map(x=>-x))})))
    const body=rows.join('\n').split('\n').map(row=>row?pad+'    '+row:'').join('\n')
    const group=`entity ${key} {\n${pad}    type=group; pos=${center};\n${body}\n${pad}}`
    return splice(chars,[...items.slice(0,-1).map(n=>removal(chars,n)),[last.start,last.end,group]])
}
export function unwrap(view,name,children){
    const [parent]=check(view,[name])
    const items=view.nodes.filter(n=>n.parent===name)
    if(!items.length||parent.values.type!=='group'||Object.keys(parent.values).some(k=>!['type','pos','rot','size'].includes(k)))
        throw Error(tr('只支持解组含有子实体和变换的普通组','Choose a group with children and a transform to ungroup'))
    if(items.length>64||!items.every(translate))throw Error(tr('仅支持包含 1 至 64 个物件或灯光的组','Use a group of 1 to 64 objects or lights'))
    const chars=Array.from(view.text),edits=[]
    for(const key of Object.keys(parent.values)){
        const span=parent.assignments?.[key]
        if(!span||span[0]<parent.body||chars[span[1]-1]!==';')throw Error(tr('未找到组属性，请刷新预览','Group properties missing. Refresh the preview'))
        edits.push([...span,''])
    }
    for(const item of items){
        const pure=(parent.values.rot||[]).every(x=>!x)&&(parent.values.size||[]).every(x=>x===1)
        edits.push(...transform(item,pure?{pos:shifted(item,parent.values.pos||[0,0,0])}:relativeTo(view,item,parent.parent)))
        children.push(item.name)
    }
    const pad=indent(chars,parent.start).indent
    const raw=rewrite(chars,parent.body,parent.end-1,edits).trim()
    const body=raw.split('\n').map(row=>row.startsWith(pad+'    ')?row.slice(4):row).join('\n')
    return splice(chars,[[parent.start,parent.end,body]])
}
export function moveBranches(view,names,owner,keepWorld=true){
    const parent=node(view,owner,true)
    const items=check(view,names).filter(n=>n.parent!==owner)
    if(!items.length)return view.text
    if(keepWorld&&items.some(n=>n.values.type==='camera'))throw Error(tr('相机目标由关卡控制，请用普通拖动调整相机层级','The level controls the camera target. Drag normally to change its parent'))
    if(parent.values.type==='material'||items.some(n=>inside(n,parent)))throw Error(tr('不能移动到材质、自身或下级实体','Cannot move under a material, itself or its descendants'))
    const chars=Array.from(view.text)
    const text=items.map(n=>block(chars,n,keepWorld&&translate(n)?transform(n,relativeTo(view,n,owner)):[]))
    return splice(chars,[...items.map(n=>removal(chars,n)),insert(chars,parent,text.join('\n'))])
}
export function erase(view,names){
    const chars=Array.from(view.text)
    return splice(chars,check(view,names).map(n=>removal(chars,n)))
}
function unique(used,name) {
    const stem=name.replace(/\d+$/,'').slice(0,88)
    let i=1
    while(used.has(stem+i))i++
    return stem+i
}
function references(chars,n,rename){
    const edits=[[n.identifier,n.identifier+n.name.length,rename.get(n.name)]]
    for(const [field,v] of Object.entries(n.values)){
        if(typeof v!=='string'||field.endsWith('_map')||['src','environment','irradiance','clip'].includes(field))continue
        const material=materialReference(field),ref=material?v:v.startsWith('$')&&v.slice(1)
        if(!rename.has(ref))continue
        const [a,b]=n.spans[field]
        const value=(material?'':'$')+rename.get(ref)
        edits.push([a,b,chars[a]==='"'?JSON.stringify(value):value])
    }
    return edits
}
export function duplicate(view,names,copies,requested){
    const items=check(view,names),used=new Set(view.entries.keys())
    const chars=Array.from(view.text),rename=new Map(),edits=[]
    if(requested){checkName(view,requested);used.add(requested)}
    const trees=items.map(item=>view.nodes.filter(n=>inside(item,n)))
    for(const nodes of trees)for(const n of nodes){
        if(['sky','camera'].includes(n.values.type))throw Error(tr('场景只允许一台相机和一个天空','Use one camera and one sky per scene'))
        const next=requested&&n===items[0]?requested:unique(used,n.name)
        used.add(next);rename.set(n.name,next)
    }
    for(const nodes of trees){
        const n=nodes[0],pad=indent(chars,n.start).indent
        const clone=rewrite(chars,n.start,n.end,nodes.flatMap(entry=>references(chars,entry,rename)))
        let at=n.end
        const lineEnd=chars.indexOf('\n',at)
        if(lineEnd>=0&&/^\s*(#|\/\/)/.test(chars.slice(at,lineEnd).join('')))at=lineEnd
        edits.push([at,at,'\n'+pad+clone])
    }
    copies.push(...names.map(name=>rename.get(name)))
    return splice(chars,edits)
}
