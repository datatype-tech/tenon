/** Generated Markdown pages supply signatures, overloads and exact F12 locations. */
import {state as S} from './core.js'
export const apiFile='$sdk/guides/bid-api.md'
const pages=[apiFile,'$sdk/guides/bid-platform.md']
let last=[]
const modules=new Map()
function load(){
    if(pages.every((path,i)=>last[i]===S.sdk[path]))return
    modules.clear()
    last=pages.map(path=>S.sdk[path])
    pages.forEach((path,i)=>indexPage(path,last[i]))
}
function indexPage(path,guide){
    let record
    for(const [i,row] of (guide||'').split('\n').entries()){
        const heading=row.match(/^## (std(?:\.\w+)?) · (.+)$/)
        const site={path,line:i+1,column:1}
        if(heading){
            const [,name,title]=heading
            const id=name.replace(/^std\./,'')
            record={...site,name:id,type:'namespace',signature:id,detail:name+' · '+title,entries:new Map()}
            modules.set(name,record)
            if(name!=='std')modules.get('std')?.entries.set(id,record)
            continue
        }
        const match=row.match(/^(\w+)(\(.*\))? → (.*)$/)
        if(!record||!match)continue
        const [,name,params]=match,entries=record.entries
        const full=record.name==='std'?'std':'std.'+record.name
        const item=entries.get(name)||{...site,name,type:params?'function':'constant',signature:row,overloads:[]}
        item.overloads.push(row)
        item.detail=item.overloads.map(s=>full+'.'+s).join('\n')
        entries.set(name,item)
    }
}
export function standardNames(){
    load()
    return [...modules.keys()]
}
export function standard(name){
    load()
    return modules.get(name)
}
export function standardMembers(before,fields) {
    /** import("std").math.sin, std.math.sin, math.sin and directly imported functions. */
    const chain=before.match(/(?:import\s*\(\s*"([\w.]+)"\s*\)|\b(\w+))\s*\.\s*(?:(\w+)\s*\.\s*)?$/)
    if(!chain)return
    const [,direct,alias,child]=chain
    const record=fields.get(alias)
    const root=direct||record?.import
    if(!root)return
    const path=[root,record?.construct,child].filter(Boolean).join('.')
    const mod=standard(path)
    if(mod)return [...mod.entries.values()]
}
