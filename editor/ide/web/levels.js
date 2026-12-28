// Cache the parser's names and offsets alongside the exact source they describe.
// Never resolve references in a comment or against an older draft.
import {state as S,act,tabFor,api,source,file,on,emit,debounce,guard,demo,textOf} from './core.js'
import {resolve} from './structure.js'

const levels=new Map(),waiting=new WeakMap()
const files=new Set(['src','albedo_map','metal_rough_map','emissive_map','normal_map',
    'occlusion_map','opacity_map','environment','irradiance'])
export function tmlError(path,error){
    const line=+(error.message.match(/(?:line |:)(\d+)[:\s]/)?.[1]||1)
    return {path,line,column:1,severity:'error',message:error.message,source:'TML'}
}
function lines(text) {
    const starts=[0]
    let i=0
    for(const c of text){i++;if(c==='\n')starts.push(i)}
    return offset=>{
        let a=0,b=starts.length
        while(a+1<b){
            const mid=(a+b)>>>1
            if(starts[mid]>offset)b=mid
            else a=mid
        }
        return a+1
    }
}
function record(path,{text,nodes}){
    const current=levels.get(path)
    if(current?.text===text)return current
    const line=lines(text),names=new Set(nodes.map(n=>n.name)),edges=[]
    for(const n of nodes){
        for(const [field,value] of Object.entries(n.values)){
            if(!value||typeof value!=='string'||!n.spans[field])continue
            const edge={from:path,entity:n.name,field,line:line(n.spans[field][0])}
            if(files.has(field)){
                if(!value.startsWith('builtin:'))edges.push({...edge,to:resolve(path,value)})
            }else if(field==='material'||(value.startsWith('$')&&names.has(value.slice(1)))){
                edges.push({...edge,to:path,target:field==='material'?value:value.slice(1)})
            }
        }
    }
    const next={text,edges,names,outline:nodes.map(n=>({name:n.name,line:line(n.start)}))}
    levels.set(path,next)
    emit('levelIndex')
    return next
}
export function withLevels(original) {
    const active=new Map([...levels].filter(([path,row])=>file(path)&&source(path)===row.text))
    if(!active.size)return original
    // Keep prefabs and built-ins, which carry SDK-specific targets from the host.
    const edges=original.edges.filter(e=>!active.has(e.from)||e.field==='prefab'||e.to.startsWith('sdk/'))
    const issues=original.issues.filter(i=>!active.has(i.file))
    for(const [path,row] of active){
        for(const edge of row.edges){
            edges.push(edge)
            const missing=edge.target?!row.names.has(edge.target):!file(edge.to)
            if(missing)issues.push({file:path,level:'error',line:edge.line,
                detail:edge.entity+'.'+edge.field+' → '+(edge.target||edge.to)+' 缺失'})
        }
    }
    return {...original,issues,edges}
}
export function outlineFor(t){
    const level=levels.get(t.path)
    return level?.text===textOf(t)?level.outline:null
}
async function check(t){
    if(!S.tabs.includes(t)||t.mode!=='source')return
    const path=t.path,text=textOf(t),token=Symbol()
    waiting.set(t,token)
    const expired=()=>waiting.get(t)!==token||tabFor(path)!==t||t.mode!=='source'||text!==textOf(t)
    try{
        if(!outlineFor(t)){
            const result=await api('scene',{path,text,outline:true,width:640})
            if(expired())return
            record(path,result)
        }
        act.issues(path,[])
    }catch(error){
        if(expired()||error.name==='AbortError')return
        act.issues(path,[tmlError(path,error)])
        emit('levelIndex')
    }
    if(t===S.tab)act.drawInspector()
}
export function levelsSetup(){
    const delays=new WeakMap()
    on('scene',view=>record(view.path,view))
    on('change',t=>{
        if(t.kind!=='scene'||t.mode!=='source')return
        if(!delays.has(t))delays.set(t,debounce(guard(()=>check(t)),440))
        delays.get(t)()
    })
    on('active',t=>{if(t?.kind==='scene'&&t.mode==='source')guard(check)(t)})
    on('closed',t=>{
        if(t.kind!=='scene')return
        delays.get(t)?.cancel()
        if(!demo||levels.get(t.path)?.text!==t.saved)levels.delete(t.path)
        emit('levelIndex')
    })
    on('files',()=>{for(const path of levels.keys())if(!file(path))levels.delete(path)})
}
