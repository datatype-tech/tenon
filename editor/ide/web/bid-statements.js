/** Source breakpoints stop immediately *before* a statement. Do not add
 * a statement to expression bodies, a control header, an unbraced branch,
 * a module initializer or a declaration-only object. */
import {index,scripts} from './symbols.js'
import {scopeIndex} from './bid-scope.js'
import {tr,source} from './core.js'
import {comparison} from './source-condition.js'

const code = r=>r.kind==='function'||r.kind==='lambda'
export function statements(path,text=source(path)){
    if(!text||path.startsWith('$sdk/'))return []
    const info=index(path,text)
    if(info.statements)return info.statements
    const {regions,words:w,matches,bodyEnd,point,offsets,problem}=scopeIndex(info)
    if(problem)return []
    const result=[],declarations=new Map()
    for(const r of regions)if(r.id!=null)declarations.set(r.id,r)
    for(const r of regions){
        if(!code(r)&&r.kind!=='block')continue
        const start=r.kind==='block'?r.start:r.head
        if(w[start]!=='{')continue
        let owner=r
        while(owner?.kind==='block'||['loop','branch'].includes(owner?.kind))owner=owner.parent
        if(!owner||!code(owner))continue
        const end=matches[start]
        for(let i=start+1;i<end;){
            if(w[i]===';'){i++;continue}
            if(w[i]==='case'||w[i]==='default'){
                while(i<end&&w[i]!==':')i=matches[i]>i?matches[i]+1:i+1
                i++
                continue
            }
            if(w[i]==='@'){
                i+=2
                while(w[i]==='.')i+=2
                if(w[i]==='(')i=matches[i]+1
                continue
            }
            let k=i
            while(w[k]==='private'||w[k]==='export')k++
            if(w[k]==='var'){
                const decl=declarations.get(k+(['static','const'].includes(w[k+1])?2:1))
                if(decl){i=decl.end;continue}
            }
            const next=bodyEnd(k)
            if(next<=i||next>end)break
            if(!['{','define','else'].includes(w[k])){
                const from=offsets[i]
                const snippet=text.slice(from,from+160).split('\n',1)[0].trimEnd()
                result.push({...point(from),snippet,owner:w[owner.id]||'λ'})
            }
            i=next
        }
    }
    return info.statements=result.sort((a,b)=>a.from-b.from)
}

export const keyOf=p=>p.path+'#'+p.line+':'+p.column
export function locate(rule,items=statements(rule.path)){
    let same=null,other=false
    for(const p of items){
        if(rule.snippet!==p.snippet||rule.owner!==p.owner)continue
        if(p.line===rule.line&&p.column===rule.column)return p
        if(same)other=true
        same=p
    }
    return other?null:same
}

export function atCursor(path,line,from) {
    const list=statements(path).filter(p=>p.line===line)
    return list.findLast(p=>p.from<=from)||list[0]
}

async function fileRecord(path,text,items) {
    const encoder=new TextEncoder()
    const digest=await crypto.subtle.digest('SHA-256',encoder.encode(text))
    const sha=[...new Uint8Array(digest)].map(b=>b.toString(16).padStart(2,'0')).join('')
    let at=0,offset=0
    const positions=items.map(p=>{
        offset+=encoder.encode(text.slice(at,p.from)).length
        at=p.from
        return offset
    })
    return [path,sha,positions]
}

/** Both sides assign IDs 1..n in the order in which files appear here.
 * Keep the compiled text by reference for stale-source checks at a stop. */
export async function plan(rules){
    const sites=[null],ids=new Map(),sources=new Map(),stops=[],files=[]
    for(const path of scripts()){
        const text=source(path)
        if(text==null)throw Error(tr('缺少工程源码 · ','Project source missing · ')+path+tr('，请刷新工程','. Refresh the project.'))
        const items=statements(path,text)
        if(!items.length)continue
        if(sites.length+items.length>16385)throw Error(tr('源码调试支持最多 16384 条语句','Source debugging supports up to 16384 statements'))
        sources.set(path,text)
        files.push(fileRecord(path,text,items))
        for(const site of items){
            ids.set(keyOf(site),sites.length)
            sites.push(site)
        }
    }
    const resolved=new Set()
    for(const rule of rules){
        const p=locate(rule),id=p&&ids.get(keyOf(p))
        if(!id||resolved.has(id))throw Error(tr('断点已移动或重复 · ','Breakpoint moved or duplicated · ')+rule.path+':'+rule.line+tr('，请重新设置','. Set it again'))
        stops.push([id,rule.watch,rule.skip,rule.values,comparison(rule.condition,rule.values)])
        resolved.add(id)
    }
    const lines={files:await Promise.all(files),stops}
    for(const [path,text] of sources)if(text!==source(path))throw Error(tr('草稿已更改，请重新启动','Draft changed. Restart'))
    return {lines,sites,ids,sources}
}
