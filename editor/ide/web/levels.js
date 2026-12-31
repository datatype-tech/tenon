/** Cache the parser's names and offsets alongside the exact source they describe.
 * Never resolve references in a comment or against an older draft. */
import {tr,state as S,act,tabFor,api,source,file,on,emit,debounce,guard,demo,textOf} from './core.js'
import {resolve} from './structure.js'
import {declarations,materialChecks} from './surface-index.js'

const levels=new Map(),waiting=new WeakMap()
const files=new Set(['src','material_file','albedo_map','metal_rough_map','emissive_map','normal_map',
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
function record(path,{text,nodes},notify=true,base=path,raw=text,shift=0){
    const current=levels.get(path)
    if(current?.text===raw&&!current.issue)return current
    const lookup=lines(text),line=offset=>Math.max(1,lookup(offset)-shift),names=new Set(nodes.map(n=>n.name)),edges=[]
    for(const n of nodes){
        for(const [field,value] of Object.entries(n.values)){
            if(!value||typeof value!=='string'||!n.spans[field])continue
            const edge={from:path,entity:n.name,field,line:line(n.spans[field][0])}
            if(files.has(field)){
                if(!value.startsWith('builtin:'))edges.push({...edge,to:resolve(base,value),span:n.spans[field],value})
                else if(field==='src'){
                    const asset=value.slice(8),type=asset==='Courier'?'characters':'props',lod=n.values.lod
                    edges.push({...edge,to:'sdk/library/'+type+'/'+asset+(lod?'_L'+lod:'')+'.glb'})
                }
            }else if(field==='material'||(value.startsWith('$')&&names.has(value.slice(1)))){
                edges.push({...edge,to:path,target:field==='material'?value:value.slice(1)})
            }
        }
    }
    {
        const lines=text.split('\n')
        for(const [i,row] of lines.entries()){
            const tag=row.match(/^\s*# @tenon-prefab ([a-zA-Z_]\w{0,95}) ([\da-f]{64})\s*$/)
            if(tag)edges.push({from:path,to:'prefabs/'+tag[1]+'.tnpf',version:tag[2],
                line:shift?0:i+1,entity:'',field:'prefab'})
        }
    }
    if(shift)for(const edge of edges)edge.line=0
    const next={text:raw,edges,names,materials:declarations(base,nodes,line),identifier:nodes.find(n=>n.name==='Game')?.identifier,
        outline:nodes.map(n=>({name:n.name,line:line(n.start)}))}
    levels.set(path,next)
    if(notify)emit('levelIndex')
    return next
}
export function withLevels(original) {
    const active=new Map([...levels].filter(([path,row])=>file(path)&&source(path)===row.text))
    if(!active.size)return original
    /** Keep the host's SDK, template version and import diagnostics on saved
     * files. Only replace its edges with an outline when a draft differs. */
    if(!demo)for(const [path,row] of active)if(row.text===S.sources[path])active.delete(path)
    const edges=original.edges.filter(e=>!active.has(e.from))
    const issues=original.issues.filter(i=>!active.has(i.file))
    const check=materialChecks(source)
    for(const [path,row] of active){
        for(const error of check(path,row.materials))issues.push(error)
        if(row.issue)issues.push(row.issue)
        for(const edge of row.edges){
            edges.push(edge)
            const missing=edge.target?!row.names.has(edge.target)&&path.endsWith('.tnm'):
                !edge.to.startsWith('sdk/')&&!file(edge.to)
            if(missing)issues.push({file:path,level:'error',line:edge.line,
                detail:edge.entity+'.'+edge.field+' → '+(edge.target||edge.to)+tr(' 缺失',' missing')})
        }
    }
    return {...original,issues,edges}
}
/** A browser project may contain many levels which have never been opened.
 * Use the engine's outline-only mode without rendering, loading meshes or running Bid. */
export async function scanLevels(progress){
    const scenes=[...S.files.values()].filter(f=>(f.kind==='scene'||f.kind==='prefab')&&(demo||tabFor(f.path)))
    let changed=false
    try{
        for(const [i,{path}] of scenes.entries()){
            if(progress&&!progress(i+1,scenes.length))return
            const raw=source(path)
            if(raw==null||levels.get(path)?.text===raw&&!levels.get(path)?.issue)continue
            let base=path,text=raw,shift=0
            try{
                if(path.endsWith('.tnpf')){
                    const {origin,entity}=JSON.parse(raw)
                    if(typeof origin!=='string'||typeof entity!=='string')throw Error(tr('预制体格式错误','Invalid prefab'))
                    base=resolve('assets/Origin.tnm',origin)
                    if(!base.startsWith('assets/'))throw Error(tr('预制体源文件超出资源目录','Prefab source is outside the asset directory'))
                    text='level Prefab {\n'+entity+'\n}'
                    shift=1
                }
                const data=await api('scene',{path:base,text,outline:true,width:640})
                if(file(path)&&raw===source(path))record(path,data,false,base,raw,shift)
            }catch(e){
                if(!file(path)||raw!==source(path))continue
                levels.set(path,{text:raw,edges:[],issue:{file:path,line:1,level:'error',detail:e.message}})
            }
            changed=true
        }
    }finally{if(changed)emit('levelIndex')}
}
export function relocationIndex(path,text){
    const row=levels.get(path)
    if(!row||row.text!==text||row.issue)throw Error(row?.issue?.detail||tr('请先刷新关卡索引','Refresh the level index first'))
    return row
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
