import {tr} from './project-language.js'
/** Keep the project graph usable when a static editor has no local scanner.
 * Never interpret an expression or access the network to resolve a string. */
import {assetPath,readAsset,resource} from './surface-asset.js'
import {readTerrain} from './land-data.js'
import {readPhysics} from './physics-data.js'
import {readMatch,references as libraries,companion} from './match-data.js'
import {readRig,resolve as rigFile} from './rig-data.js'
import {maps} from './surface-data.js'
import {ruleReferences} from './preflight.js'
const asset=/[.](tnm|tnw|gltf|glb|hdr|tgi|tvg|tvt|tnav|tnam|tnfx|terrain\.json|physics\.json|rig\.json|match\.json|material\.json|png|jpeg|jpg|wav|ogg|flac|mp3|ttf|otf|webp|bin|film\.json)$/i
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
    const edges=[],issues=graph.issues.filter(row=>!row.detail?.startsWith(tr('未解析到关卡字面量 ','Unresolved level literal '))||
        source(row.file)===undefined)
    const manifest=[]
    function link(from,to,field,line=0,entity=''){edges.push({from,to,field,line,entity})}
    for(const e of graph.edges){
        if(e.field==='sdk'){
            if(staticHost||source('tenon.assets')!=null)continue
            manifest.push(e)
        }
        if((e.field==='literal'||['speech','music','effects','ambience'].includes(e.field)||e.from==='assets/tenon.hud.json'||
            e.from.endsWith('.material.json')||e.from.endsWith('.match.json')||e.from.endsWith('.rig.json')||
            e.from.endsWith('.physics.json')||e.from.endsWith('.terrain.json'))&&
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
                    issues.push({file:path,level:'warning',line,detail:tr('未解析到关卡字面量 ','Unresolved level literal ')+name})
                    link(path,pathKey,'literal',line)
                }
            }
        }
        if(assetPath(path)&&typeof source(path)==='string'){
            const info={}
            try{
                const props=readAsset(source(path),path,source,info)
                for(const key of info.maps??Object.keys(maps))if(props[key]){
                    const to=resource(path,props[key])
                    if(!files.has(to))issues.push({file:path,level:'error',line:1,detail:tr('材质贴图缺失 ','Material map missing ')+to})
                    link(path,to,key,1)
                }
            }catch(e){issues.push({file:path,level:'error',line:1,detail:e.message})}
            if(info.external)link(path,info.external,'parent',1)
        }
        if(path.endsWith('.terrain.json')&&source(path)!==undefined){
            try{
                const terrain=readTerrain(source(path))
                for(const item of terrain.scatter)if(item.style==='model'){
                    const to=rigFile(f,item.src)
                    link(path,to,'scatter',0,item.name)
                    if(!files.has(to))issues.push({file:path,level:'error',line:1,detail:tr('缺少散布模型 · ','Scatter model missing · ')+to})
                }
            }catch(e){issues.push({file:path,level:'error',line:1,detail:e.message})}
        }
        const physical=path.endsWith('.physics.json')
        const matching=path.endsWith('.match.json')
        if((matching||physical||path.endsWith('.rig.json'))&&source(path)!==undefined){
            try{
                const rig=matching?readMatch(source(path)):physical?readPhysics(source(path)):readRig(source(path))
                if(matching){
                    let count=rig.clips.length
                    for(const entry of libraries(f,rig)){
                        const to=entry.path
                        link(path,to,'library',0,entry.name)
                        if(!files.has(to))issues.push({file:path,level:'error',line:1,detail:tr('缺少动作库 · ','Animation library missing · ')+to})
                        else if(source(to)!==undefined)count+=companion(f,rig,to,source(to)).clips.length
                    }
                    if(count>128)throw Error(tr('合并后最多 128 个动作片段','Up to 128 clips after merging'))
                }
                const refs=matching?[['match',rig]]:physical?[['physics',rig.model&&rig]]:[['rig',rig],['transfer',rig.transfer]]
                for(const [field,entry] of refs)if(entry){
                    const to=rigFile(f,entry.model)
                    link(path,to,field)
                    if(!files.has(to))issues.push({file:path,level:'error',line:1,detail:tr('缺少骨骼模型 · ','Skeleton model missing · ')+to})
                }
            }catch(e){issues.push({file:path,level:'error',line:1,detail:e.message})}
        }
        if(path==='assets/tenon.behavior.json'){
            const text=source(path)
            try{edges.push(...ruleReferences(JSON.parse(text),text))}catch{continue}
        }
        if(path==='assets/tenon.hud.json'){
            let doc
            try{doc=JSON.parse(source(path))}catch{continue}
            if(!Array.isArray(doc?.widgets))continue
            const attach=(name,key,id='')=>{
                if(typeof name!=='string'||!name||/[:\\\x00-\x1f]/.test(name)||
                    name.split('/').some(k=>!k||k==='.'||k==='..'))return
                const to='assets/'+name
                if(!files.has(to))issues.push({file:path,level:'error',line:1,detail:tr('界面资源缺失 ','UI asset missing ')+to})
                link(path,to,key,0,id)
            }
            attach(doc.latin,'latin');attach(doc.han,'han')
            for(const w of doc.widgets)if(w?.type==='image')attach(w.src,'src',typeof w.id==='string'?w.id:'')
        }
        if(path.endsWith('.film.json')){
            let doc
            try{doc=JSON.parse(source(path))}catch{continue}
            const parent=path.slice(0,path.lastIndexOf('/')+1)
            for(const id of ['speech','music','effects','ambience'])for(const row of Array.isArray(doc?.[id])?doc[id]:[]){
                const name=row?.[1]
                if(typeof name!=='string'||!name||/[:\\\x00-\x1f]/.test(name)||
                    name.split('/').some(k=>!k||k==='.'||k==='..'))continue
                if(!files.has(parent+name))issues.push({file:path,level:'error',line:1,detail:tr('音轨缺失 ','Audio track missing ')+parent+name})
                link(path,parent+name,id,0,typeof row[0]==='number'?row[0]+' s':'')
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
