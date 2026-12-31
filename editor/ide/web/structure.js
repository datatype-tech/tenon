import {tr} from './project-language.js'
/** TML offsets come from the engine in Unicode code points, not JS code units.
 * Only splice parsed spans. Source outside an edited entity stays byte-identical. */
const valid=/^[A-Za-z_][A-Za-z0-9_]{0,95}$/
export function splice(chars,edits) {
    const parts=[]
    let cursor=0
    for(const [a,b,value] of edits.sort(([a],[b])=>a-b)) {
        if(!(cursor<=a&&a<=b&&b<=chars.length))throw Error(tr('实体源码位置已失效，请刷新场景','Entity source moved. Refresh the scene'))
        parts.push(chars.slice(cursor,a).join(''),value)
        cursor=b
    }
    return parts.join('')+chars.slice(cursor).join('')
}
export function indent(chars,at){
    const before=chars.slice(at?chars.lastIndexOf('\n',at-1)+1:0,at).join('')
    return {indent:before.match(/^[\t ]*/)[0],blank:!before.trim()}
}
export function insert(chars,parent,text){
    const end=parent.end-1
    if(chars[end]!=='}')throw Error(tr('无效的实体结尾','Invalid entity ending'))
    const line=indent(chars,end)
    const base=line.blank?line.indent:indent(chars,parent.start).indent
    const prefix=base+'    '
    const block=text.split('\n').map(row=>row?prefix+row:'').join('\n')
    const at=line.blank?end-base.length:end
    return [at,at,(line.blank?'':'\n')+block+'\n'+(line.blank?'':base)]
}
export function checkName(view,name){
    if(!valid.test(name))throw Error(tr('名称应以字母或下划线开头，最多 96 个英文字母、数字或下划线','Use up to 96 letters, digits or underscores. Start with a letter or underscore'))
    if(view.nodes.some(n=>n.name===name))throw Error(tr('实体名称已存在 · ','Entity name taken · ')+name)
}
export function linked(view,name) {
    return (Object.hasOwn(view.prefabs.owners,name)&&!!view.prefabs.owners[name])||view.prefabs.links.some(l=>l.entity===name)
}
export function node(view,name,structural=false){
    const item=view.nodes.find(n=>n.name===name)
    if(!item)throw Error(tr('未找到实体 · ','Entity missing · ')+name)
    if(structural&&linked(view,name))throw Error(tr('请先解除预制体关联，再调整层级或名称','Unlink the prefab before changing its parent or name'))
    return item
}
export function resolve(level,source) {
    const path=level.split('/').slice(0,-1)
    for(const part of source.split('/')){
        if(part==='..')path.pop()
        else if(part&&part!=='.')path.push(part)
    }
    return path.join('/')
}
export function relative(level,path){
    if(![level,path].every(s=>s.startsWith('assets/')&&!/[\\:"\u0000-\u001f]/.test(s)&&
        s.split('/').every(part=>part&&!['.','..'].includes(part))))throw Error(tr('请使用 assets 目录中的资源和关卡','Use assets and levels from the assets folder'))
    const from=level.split('/').slice(0,-1),to=path.split('/')
    while(from.length&&from[0]===to[0]){from.shift();to.shift()}
    return '../'.repeat(from.length)+to.join('/')
}
/** Validate numeric overrides before inserting them in a level draft. */
function pageOptions(budget){
    if(!budget)return ''
    const {error_px:e,cache_kib:c,gpu_kib:g,load_pages:r}=budget
    if(!Number.isFinite(e)||e<0||e>64||![c,g,r].every(Number.isSafeInteger)||
        c<1||c>524288||g<6||g>98304||r<1||r>65535)throw Error(tr('网格预算无效','Invalid mesh budgets'))
    return ' error_px='+e+'; cache_kib='+c+'; load_pages='+r+';'+(g===98304?'':' gpu_kib='+g+';')
}

export function instance(view,parent,name,path,position=[0,0,0],shot,budget) {
    checkName(view,name)
    const owner=node(view,parent,true)
    const chars=Array.from(view.text)
    const value=JSON.stringify(relative(view.path,path))
    const paged=path.endsWith('.tvg')
    const motion=paged?pageOptions(budget):shot?.clip?` clip=${JSON.stringify(shot.clip)}; offset=${+shot.time||0}; loop=true;`:''
    const kind=paged?'paged':path.endsWith('.terrain.json')?'terrain':path.endsWith('.tnfx')?'effect':'model'
    const block=`entity ${name} { type=${kind}; src=${value}; pos=${position}; rot=0,0,0; size=1,1,1;${motion} }`
    return splice(chars,[insert(chars,owner,block)])
}
export function assign(view,name,key,path) {
    const n=node(view,name),chars=Array.from(view.text)
    const span=n.spans[key]
    const text=path?JSON.stringify(relative(view.path,path)):'""'
    if(span&&span[0]>=0)return splice(chars,[[...span,text]])
    if(!path)return view.text
    if(chars[n.body-1]!=='{')throw Error(tr('未找到属性插入点','Property insertion point missing'))
    const indentText=indent(chars,n.start).indent
    const before=chars[n.body]==='\n'?'\n'+indentText+'    ':' '
    return splice(chars,[[n.body,n.body,before+key+'='+text+';']])
}
export function animation(view,name,values,path) {
    const n=node(view,name,true),chars=Array.from(view.text)
    if(n.values.src!==path||chars[n.body-1]!=='{')throw Error(tr('实体模型已更换，请重新选择片段','Model changed. Select a clip again'))
    const changes=[],add=[]
    for(const [key,value] of Object.entries(values)) {
        const span=n.spans[key]
        if(!values.clip){
            if(!span)continue
            const full=n.assignments?.[key]
            if(!full||full[0]<n.body||chars[full[1]-1]!==';')throw Error(tr('无法定位动画属性，请刷新场景','Animation property missing. Refresh the scene'))
            let [a,b]=full
            const line=chars.lastIndexOf('\n',a-1)+1
            const end=chars.indexOf('\n',b)
            if(end>=0&&!chars.slice(line,a).join('').trim()&&!chars.slice(b,end).join('').trim()){
                a=line;b=end+1
            }else if(chars[a-1]===' ')a--
            changes.push([a,b,''])
        }else if(span)changes.push([...span,JSON.stringify(value)])
        else add.push(key+'='+JSON.stringify(value)+';')
    }
    if(add.length){
        const sep=chars[n.body]==='\n'?'\n'+indent(chars,n.start).indent+'    ':' '
        changes.push([n.body,n.body,sep+add.join(sep)])
    }
    return splice(chars,changes)
}
/** Named materials and maps use unprefixed references, even when enclosed in quotes. */
const materialKeys=new Set(['material','albedo_source','metal_rough_source','emissive_source','normal_source','occlusion_source'])
export const materialReference=key=>materialKeys.has(key)

export function rename(view,name,next) {
    if(name==='Game')throw Error(tr('不能重命名场景根实体','Cannot rename the root entity'))
    const current=node(view,name,true)
    if(name===next)return view.text
    checkName(view,next)
    const chars=Array.from(view.text)
    if(chars.slice(current.identifier,current.identifier+name.length).join('')!==name)throw Error(tr('未找到实体名称','Entity name missing'))
    const edits=[[current.identifier,current.identifier+name.length,next]]
    for(const item of view.nodes){
        for(const [key,value] of Object.entries(item.values)){
            if(typeof value!=='string'||key.endsWith('_map')||['src','environment','irradiance'].includes(key))continue
            const material=current.values.type==='material'&&materialReference(key)&&value===name
            if(!material&&value!=='$'+name)continue
            if(linked(view,item.name))throw Error(tr('有预制体引用此实体，请先解除关联','Unlink prefabs that reference this entity first'))
            const [a,b]=item.spans[key],ref=material?next:'$'+next
            edits.push([a,b,chars[a]==='"'?JSON.stringify(ref):ref])
        }
    }
    return splice(chars,edits)
}
export function reparent(view,name,parent){
    if(name==='Game')throw Error(tr('不能移动场景根实体','Cannot move the root entity'))
    const n=node(view,name,true),target=node(view,parent,true)
    if(n.parent===parent)return view.text
    if(n.start<=target.start&&target.end<=n.end)throw Error(tr('实体不能挂到自身或下级实体','An entity cannot be its own parent or a child of its descendants'))
    const chars=Array.from(view.text)
    const line=indent(chars,n.start)
    const start=line.blank?n.start-line.indent.length:n.start
    let end=n.end
    if(line.blank&&chars[end]==='\n')end++
    const text=chars.slice(n.start,n.end).join('').split('\n')
        .map(row=>row.startsWith(line.indent)?row.slice(line.indent.length):row).join('\n')
    return splice(chars,[[start,end,''],insert(chars,target,text)])
}
