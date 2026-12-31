/** Lexical index for navigation and completions. Type diagnostics come from bid check. */
import {state as S,source,ext} from './core.js'
import {scopeIndex} from './bid-scope.js'
import {modules,references} from './bid-modules.js'
import {standard,standardMembers,apiFile} from './standard.js'
const cache=new Map()
const identifier=/[A-Za-z_]\w*/g
const erase=text=>text.replace(/[^\n]/g,' ')
export function mask(text) {
    return text.replace(/\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|(?![\s\S]))|"(?:\\.|[^"\\\n])*(?:"|$)|'(?:\\.|[^'\\\n])*(?:'|$)/gm,erase)
}
export function modulePath(path) {
    return path.replace(/^\$sdk\//,'tenon/').replace(/\.bid$/,'').replaceAll('/','.')
}
export function moduleFile(name,path='') {
    if(name==='std'||name.startsWith('std.'))return standard(name)?.path||apiFile
    if(name.startsWith('tenon.'))return '$sdk/'+name.slice(6).replaceAll('.','/')+'.bid'
    return (path.startsWith('$sdk/')?'$sdk/':'')+name.replaceAll('.','/')+'.bid'
}
/** Walk the exact local import expression. Comments can surround any token,
 * and a long comment must not truncate the argument used by a file move. */
function readImport(text,path,start,line){
    const next=/\s+|\/\/[^\n]*|\/\*[\s\S]*?\*\/|[()]|"[\w.]+"/y
    next.lastIndex=start+6
    const read=()=>{
        for(let token;(token=next.exec(text));)if(!/^[\s/]/.test(token[0]))return token
    }
    if(read()?.[0]!=='(')return
    const value=read()
    if(value?.[0][0]!=='"'||read()?.[0]!==')')return
    const name=value[0].slice(1,-1)
    return {name,from:start,valueFrom:value.index,to:next.lastIndex,path:moduleFile(name,path),line}
}
export function parse(path,text) {
    const masked=mask(text), symbols=[],braces=[],imports=[],fields=new Map()
    let next=null,row=1,prev=0
    const tokens=/\b(var|const)\s+(?:(?:static|const)\s+)?([A-Za-z_]\w*)|\bdefine\s*\(|\bimplement\s+([\w.:]+)|\bimport\s*\(|[{}]/g
    for(const match of masked.matchAll(tokens)){
        const [token,decl,name,implementation]=match
        const start=match.index
        row+=masked.slice(prev,start).split('\n').length-1;prev=start
        if(token==='{'){braces.push(next);next=null;continue}
        if(token==='}'){const owner=braces.pop();if(owner)owner.end=start+1;continue}
        const piece=text.slice(start,start+480)
        if(token.startsWith('import')){
            const entry=readImport(text,path,start,row)
            if(entry)imports.push(entry)
            continue
        }
        const macro=!decl&&!implementation
        const id=name||implementation?.split(/[.:]+/).at(-1)||piece.match(/^define\s*\(\s*"(\w+)"/)?.[1]
        if(!id)continue
        const from=start+token.lastIndexOf(id)+(macro?piece.indexOf(id)+1:0)
        const suffix=text.slice(from+id.length,from+id.length+540)
        const signature=suffix.match(/^\s*(\([^)]*\))\s*(?:extends\s+[\w.]+(?:\([^)]*\))?\s*)?(=>\s*\{)?/)
        const parent=braces.findLast(Boolean)
        const binding=suffix.match(/^\s*=\s*(?:import\s*\(\s*"([\w.]+)"\s*\)|(\w+))(?:\.(\w+))?/)
        const type=macro?'macro':signature?(/^[A-Z]/.test(id)?'class':'function'):decl==='const'||/\bconst\s/.test(token)?'constant':'variable'
        const lineStart=text.lastIndexOf('\n',from-1)+1
        const entry={path,name:id,type,from,line:row,column:from-lineStart+1,owner:parent?.name||'',depth:braces.length,
            private:/\bprivate\s*$/.test(text.slice(lineStart,start)),
            signature:id+(signature?signature[1].replace(/\s+/g,' '):''),
            detail:text.slice(lineStart,text.indexOf('\n',from)<0?undefined:text.indexOf('\n',from)).trim().slice(0,180),
            end:text.length,import:binding?.[1],alias:binding?.[2],construct:binding?.[3]}
        if(signature?.[2])next=entry
        if(binding)fields.set(id,entry)
        symbols.push(entry)
    }
    return {path,text,symbols,imports,fields}
}
export function index(path,text=source(path)??'') {
    if(cache.get(path)?.text!==text)cache.set(path,parse(path,text))
    return cache.get(path)
}
export function scripts(includeSDK=false) {
    const result=[...S.files.values()].filter(f=>f.kind==='script').map(f=>f.path)
    if(includeSDK)result.push(...Object.keys(S.sdk).filter(path=>ext(path)==='bid'))
    return result
}
export function contextAt(path,pos,info=index(path)) {
    return info.symbols.findLast(s=>s.from<pos&&s.end>=pos&&['function','class'].includes(s.type)&&s.depth===0)
}
function imported(path,name) {
    const root=moduleFile(name,path)
    return source(root)!==undefined?root:null
}
export function members(path,before,pos,info=index(path)) {
    const fields=scopeIndex(info).visible(pos)
    const library=standardMembers(before,fields)
    if(library)return library
    const module=modules(script).receiver(info,pos)
    if(module)return [...scopeIndex(module).root.bindings.values()].filter(d=>d.public).map(d=>d.symbol)
    const direct=before.match(/import\s*\(\s*"([\w.]+)"\s*\)\s*\.$/)
    const owner=before.match(/(\w+)\s*(?:\.|::)$/)?.[1]
    if(!direct&&!owner)return null
    if(owner==='this')return info.symbols.filter(s=>s.owner===contextAt(path,pos,info)?.name&&s.depth===1)
    const record=fields.get(owner)
    const mod=direct?.[1]||record?.import||fields.get(record?.alias)?.import
    const file=mod?imported(path,mod):path
    const cls=record?.construct||(!mod?owner:'')
    if(!file)return []
    const result=(file===path?info:index(file)).symbols.filter(s=>!s.private&&(cls?s.owner===cls&&s.depth===1:s.depth===0))
    return result
}
function script(path) {
    if(path?.endsWith('.bid')&&source(path)!==undefined)return index(path)
}
export function renameSites(path,pos) {
    const paths=scripts()
    const allowed=new Set(paths)
    return references(index(path),pos,paths,p=>allowed.has(p)?script(p):undefined)
}
export function target(path,pos,text) {
    const info=index(path,text)
    const imported=info.imports.find(i=>pos>=i.from+6&&pos<=i.to)
    if(imported&&standard(imported.name))return standard(imported.name)
    if(imported&&source(imported.path)!==undefined)return {path:imported.path,from:0,line:1,name:imported.name,type:'module'}
    const env=scopeIndex(info)
    const token=env.token(pos)
    if(token<0)return
    const start=env.offsets[token]
    const name=info.text.slice(start).match(/^\w+/)?.[0]
    const resolved=env.binding(token)
    if(resolved)return resolved.symbol
    const selected=modules(script).member(info,token)
    if(selected)return selected.item?.symbol
    const before=info.text.slice(Math.max(0,start-200),start)
    const candidates=members(path,before,start,info)
    const exact=candidates?.find(s=>s.name===name)
    if(exact)return exact
    const macro=info.symbols.find(s=>s.type==='macro'&&s.name===name)
    if(macro&&!candidates)return macro
    const global=scripts().flatMap(p=>index(p).symbols.filter(s=>s.name===name&&!s.private&&(s.depth===0||candidates&&s.depth===1)))
    return global.length===1?global[0]:undefined
}
export function importsFromScripts(){
    const edges=[]
    for(const path of scripts())for(const entry of index(path).imports){
        if(!S.files.has(entry.path))continue
        edges.push({from:path,to:entry.path,line:entry.line,field:'import',entity:entry.name})
    }
    return edges
}
export function occurrences(text,name) {
    return [...mask(text).matchAll(identifier)].filter(token=>token[0]===name).map(token=>token.index)
}
