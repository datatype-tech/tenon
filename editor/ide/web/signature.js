import {showTooltip,syntaxTree} from './vendor.js'
import {el,span,act,state as S,guard} from './core.js'
import {target} from './symbols.js'

/** Read back to the closest call site, skipping nested arguments and string punctuation. */
function callSite(state){
    if(!state.selection.main.empty)return
    const end=state.selection.main.head,start=Math.max(0,end-2048)
    const prefix=state.doc.sliceString(start,end)
    const tree=syntaxTree(state)
    let depth=0,index=0
    for(let i=prefix.length-1;i>=0;i--){
        const c=prefix[i]
        if(!'(){}[],;'.includes(c))continue
        const token=tree.resolveInner(start+i,1)
        if(/remark|text|escape|format|comment|string/i.test(token.name)){
            i=token.from-start
            continue
        }
        if(')]}'.includes(c))depth++
        else if('([{'.includes(c)){
            if(depth){depth--;continue}
            if(c!=='(')return
            const before=prefix.slice(0,i)
            const fn=before.match(/\b([a-zA-Z_]\w*)\s*$/)
            if(!fn||/\b(?:if|for|while|switch|import)$/.test(fn[1])||/\bvar\s+(?:static\s+)?\w+\s*$/.test(before))return
            return {from:start+fn.index,open:start+i,index}
        }else if(!depth){
            if(c===';')return
            index++
        }
    }
}
function parts(text){
    /** Match a closing parenthesis before the return type, including callbacks. */
    const call=text.match(/^(\w+)\((.*)\)(.*)$/)
    if(!call)return
    const fields=[]
    let start=0,depth=0
    for(let i=0;i<call[2].length;i++){
        const c=call[2][i]
        if('(<['.includes(c))depth++
        else if(')>]'.includes(c)&&depth)depth--
        else if(c===','&&!depth){
            fields.push(call[2].slice(start,i).trim())
            start=i+1
        }
    }
    if(call[2])fields.push(call[2].slice(start).trim())
    return {name:call[1],fields,result:call[3]}
}
export function signatureHints(path) {
    return showTooltip.compute(['selection','doc'],state=>{
        const site=callSite(state)
        if(!site||!S.settings.signatures)return null
        const symbol=target(path,site.from,state.doc.toString())
        if(!symbol||!['function','class'].includes(symbol.type))return null
        const choices=(symbol.overloads||[symbol.signature]).map(parts).filter(Boolean)
        if(!choices.length)return null
        const fits=choices.filter(c=>c.fields.length>site.index||c.fields.at(-1)==='...')
        return {pos:site.open,above:true,create(){
            const dom=el('div','symbol-tip signature stack')
            dom.onclick=guard(()=>act.goto(symbol.path,symbol.line,symbol.column||1))
            for(const fn of (fits.length?fits:choices).slice(0,5)){
                const code=el('code','',fn.name+'(')
                fn.fields.forEach((text,i)=>{
                    if(i)code.append(', ')
                    const active=i===site.index||text==='...'&&i<site.index
                    code.append(span(text,active?'argument':''))
                })
                code.append(')'+fn.result)
                dom.append(code)
            }
            return {dom}
        }}
    })
}
