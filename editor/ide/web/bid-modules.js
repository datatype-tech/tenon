import {tr} from './project-language.js'
/** Module values in Bid have static identity. Resolve only provable paths:
 * imports, immutable aliases, grouping and modules exposed by another file.
 * Never guess a receiver type by searching for a matching method name. */
import {scopeIndex} from './bid-scope.js'

const identifier=word=>typeof word==='string'&&/^[A-Za-z_]\w*$/.test(word)
export function modules(lookup) {
    const aliases=new Map(),imports=new Map()
    function literal(info,i){
        if(!imports.has(info))imports.set(info,new Map(info.imports.map(m=>[m.from,m.path])))
        const path=imports.get(info).get(scopeIndex(info).offsets[i])
        if(path)return lookup(path)
    }
    function alias(info,item,depth) {
        if(!item||!['variable','constant'].includes(item.role))return
        if(aliases.has(item))return aliases.get(item)
        const w=scopeIndex(info).words
        /** A cycle is invalid in Bid. Keep drafts finite even before check. */
        aliases.set(item,null)
        if(w[item.i+1]!=='='||w[item.end-1]!==';')return
        const source=expression(info,item.end-2,depth+1)
        if(source&&source.first===item.i+2)aliases.set(item,source.file)
        return aliases.get(item)
    }
    function expression(info,i,depth=0) {
        if(i<0||depth>192)return
        const env=scopeIndex(info),w=env.words
        if(w[i]===')'){
            const left=env.matches[i],previous=w[left-1]
            if(previous==='import'&&left===i-2) {
                const file=literal(info,left-1)
                if(file)return {file,first:left-1}
                return
            }
            /** f(mod).member is a call, not the parenthesized alias (mod). */
            if(previous===']'||previous===')'||identifier(previous)&&previous!=='return')return
            const inner=expression(info,i-1,depth+1)
            if(inner?.first===left+1)return {file:inner.file,first:left}
            return
        }
        if(!identifier(w[i]))return
        let first=i,item=env.binding(i),owner=info
        if(w[i-1]==='.'&&w[i-2]==='this'){
            let c=env.contexts[i]
            while(c&&c.kind!=='object')c=c.parent
            item=c?.bindings.get(w[i])
            first=i-2
        }else if(w[i-1]==='.'){
            const parent=expression(info,i-2,depth+1)
            if(!parent)return
            owner=parent.file;first=parent.first
            item=scopeIndex(owner).root.bindings.get(w[i])
            if(!item?.public)return
        }
        const file=alias(owner,item,depth)
        if(file)return {first,file}
    }
    function member(info,i) {
        const {words}=scopeIndex(info)
        if(i<2||words[i-1]!=='.'||!identifier(words[i]))return
        const source=expression(info,i-2)
        if(!source)return
        const {file}=source
        const item=scopeIndex(file).root.bindings.get(words[i])
        return {file,item:item?.public?item:null}
    }
    function receiver(info,at){
        const env=scopeIndex(info)
        const i=env.indexAt(at-1)
        if(env.words[i]==='.')return expression(info,i-1)?.file
    }
    return {member,receiver}
}

/** One snapshot is shared by preview, validation and application. File-local
 * renames do not require the rest of the project to be loaded or valid. */
export function references(current,pos,paths,lookup) {
    const env=scopeIndex(current)
    const graph=modules(lookup)
    const selected=graph.member(current,env.token(pos))
    if(selected&&!selected.item)return
    const file=selected?.file||current
    const at=selected?selected.item.symbol.from:pos
    const found=scopeIndex(file).focus(at,true)
    if(!found)return
    const {item,sites}=found
    const files=new Map([[file.path,file]])
    if(!item.public||found.reason)return {...found,files}
    const watch=new Map()
    const macros=new Set()
    for(const path of paths){
        const info=lookup(path)
        if(!info)return {...found,reason:tr('工程脚本未完整索引 · ','Project scripts partially indexed · ')+path,files}
        watch.set(path,info.text)
        if(info===file||!info.text.includes(item.name))continue
        const scope=scopeIndex(info)
        if(scope.problem)return {...found,reason:path+' · '+scope.problem,files}
        for(let i=0;i<scope.words.length;i++){
            if(scope.words[i]!==item.name||graph.member(info,i)?.item!==item)continue
            const from=scope.offsets[i]
            sites.push({...scope.point(from),to:from+item.name.length,isDeclaration:false})
            if(!files.has(path)){
                files.set(path,info)
                for(const name of scope.macros)macros.add(name)
            }
        }
    }
    const conflict=next=>found.conflict(next)||(macros.has(next)?tr('引用文件中已有同名宏 ','A macro with this name exists in the referenced file ')+next:'')
    return {...found,files,watch,conflict}
}
