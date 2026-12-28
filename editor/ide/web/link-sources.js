// Keep the project graph usable when a static editor has no local scanner.
// Never interpret an expression or access the network to resolve a string.
import {assetPath,readAsset,resource} from './surface-asset.js'
import {maps} from './surface-data.js'
const asset=/[.](tnm|tnw|gltf|glb|hdr|tgi|tvg|tvt|tnav|tnam|material\.json|png|jpeg|jpg|wav|ogg|flac|mp3|ttf|otf|webp|bin|film\.json)$/i
const base=path=>path.split('/').at(-1)
function paths(files,manifest){
    const lookup=new Map()
    function put(key,path){
        if(lookup.has(key)&&lookup.get(key)!==path)lookup.set(key,null)
        else lookup.set(key,path)
    }
    for(const f of files.values())if(f.kind!=='dir'&&f.path.startsWith('assets/'))put(base(f.path),f.path)
    for(const e of manifest){
        put(base(e.to),e.to)
        put(e.to.slice(4),e.to)
    }
    return lookup
}
export function literals(text,fn){
    let start=0,line=1
    for(const match of text.matchAll(/\/\/[^\n\r]*|\/\*[\s\S]*?(?:\*\/|$)|'(?:\\.|[^'\\\r\n])*'|"(?:\\.|[^"\\\r\n])*"/g)){
        if(match[0][0]!=='"')continue
        line+=text.slice(start,match.index).split('\n').length-1
        start=match.index
        let name
        try{name=JSON.parse(match[0])}catch{continue}
        if(!asset.test(name)||/[:\\\x00-\x1f]/.test(name))continue
        const value=name
        name=name.replace(/^\/?(assets\/)?/,'')
        if(!name.split('/').some(s=>!s||s==='.'||s==='..'))fn(name,line,match.index,match[0].length,value)
    }
}
const known=new WeakMap()
function references(f,text){
    let hit=known.get(f)
    if(hit?.text!==text){
        const entries=[]
        literals(text,(name,line)=>entries.push({name,line}))
        known.set(f,hit={text,entries})
    }
    return hit.entries
}
export function addSources(graph,files,source,staticHost=false){
    const edges=[],issues=graph.issues.filter(row=>!row.detail?.startsWith('未解析到关卡字面量 ')||
        source(row.file)===undefined)
    const manifest=[]
    function link(from,to,field,line=0,entity=''){edges.push({from,to,field,line,entity})}
    for(const e of graph.edges){
        if(e.field==='sdk'){
            if(staticHost||source('tenon.assets')!=null)continue
            manifest.push(e)
        }
        if((e.field==='literal'||e.field==='speech'||e.from==='assets/tenon.hud.json'||e.from.endsWith('.material.json'))&&
            source(e.from)!==undefined)continue
        edges.push(e)
    }
    if(staticHost||source('tenon.assets')!=null)for(const [i,l] of (source('tenon.assets')||'').split('\n').entries()){
        const name=l.trim()
        if(!name||name.startsWith('#')||/[:\\]/.test(name)||name.split('/').some(s=>s==='.'||s==='..'||!s))continue
        link('tenon.assets','sdk/'+name,'sdk',i+1)
        manifest.push(edges.at(-1))
    }
    const candidates=paths(files,manifest)
    for(const f of files.values()){
        const {path,kind}=f
        if(kind==='dir')continue
        if(path.endsWith('.bid')){
            const text=source(path)
            if(!text)continue
            for(const {name,line} of references(f,text)){
                const pathKey='assets/'+name
                const dest=files.has(pathKey)?pathKey:candidates.get(name)
                if(dest)link(path,dest,'literal',line)
                else if(dest!==null&&name.endsWith('.tnm')){
                    issues.push({file:path,level:'warning',line,detail:'未解析到关卡字面量 '+name})
                    link(path,pathKey,'literal',line)
                }
            }
        }
        if(assetPath(path)&&typeof source(path)==='string'){
            try{
                const props=readAsset(source(path),path)
                for(const key of Object.keys(maps))if(props[key]){
                    const to=resource(path,props[key])
                    if(!files.has(to))issues.push({file:path,level:'error',line:1,detail:'材质贴图缺失 '+to})
                    link(path,to,key,1)
                }
            }catch(e){issues.push({file:path,level:'error',line:1,detail:e.message})}
        }
        if(path==='assets/tenon.hud.json'){
            let doc
            try{doc=JSON.parse(source(path))}catch{continue}
            if(!Array.isArray(doc?.widgets))continue
            const attach=(name,key,id='')=>{
                if(typeof name!=='string'||!name||/[:\\\x00-\x1f]/.test(name)||
                    name.split('/').some(k=>!k||k==='.'||k==='..'))return
                const to='assets/'+name
                if(!files.has(to))issues.push({file:path,level:'error',line:1,detail:'界面资源缺失 '+to})
                link(path,to,key,0,id)
            }
            attach(doc.latin,'latin');attach(doc.han,'han')
            for(const w of doc.widgets)if(w?.type==='image')attach(w.src,'src',typeof w.id==='string'?w.id:'')
        }
        if(path.endsWith('.film.json')){
            let doc
            try{doc=JSON.parse(source(path))}catch{continue}
            if(!Array.isArray(doc?.speech))continue
            const parent=path.slice(0,path.lastIndexOf('/')+1)
            for(const row of doc.speech){
                const name=row?.[1]
                if(typeof name!=='string'||!name||/[:\\\x00-\x1f]/.test(name)||
                    name.split('/').some(k=>!k||k==='.'||k==='..'))continue
                if(!files.has(parent+name))issues.push({file:path,level:'error',line:1,detail:'音轨缺失 '+parent+name})
                link(path,parent+name,'speech',0,typeof row[0]==='number'?row[0]+' s':'')
            }
        }
    }
    return {...graph,edges,issues}
}
export function referencesTo(graph,path){
    if(!graph)return []
    const within=item=>item===path||item.startsWith(path+'/')
    return [...new Set(graph.edges.filter(e=>within(e.to)&&!within(e.from)).map(e=>e.from))]
}
