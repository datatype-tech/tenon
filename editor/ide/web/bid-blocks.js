import {tr} from './project-language.js'
/** Recover lexical scopes from a Bid buffer, including incomplete drafts.
 * Offsets are UTF-16, shared with CodeMirror. No user code is evaluated. */
const pair={'(':')','[':']','{':'}'}
const pattern=/\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|(?![\s\S]))|"(?:\\.|[^"\\\n])*(?:"|\\?$)|'(?:\\.|[^'\\\n])*(?:'|\\?$)|[A-Za-z_]\w*|0[xX][a-fA-F0-9]+|\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|=>|::|[!=<>+\-*\/%]=|\.\.=?|[^\s]/gm
const identifier=s=>typeof s==='string'&&/^[A-Za-z_]\w*$/.test(s)
export function partition(text){
    const words=[],offsets=[],matches=[],stack=[],regions=[],names=new Map(),macros=new Set()
    let error=''
    for(const m of text.matchAll(pattern)){
        const w=m[0]
        if(w.startsWith('//'))continue
        if(w.startsWith('/*')){
            if(!w.endsWith('*/'))error=tr('块注释未闭合','Unclosed block comment')
            continue
        }
        if(/^["']/.test(w)&&(w.length<2||w.at(-1)!==w[0]))error=tr('字符串或字符未闭合','Unclosed string or character')
        const i=words.length
        words.push(w);offsets.push(m.index)
        if(Object.hasOwn(pair,w))stack.push(i)
        else if(w===')'||w==='}'||w===']'){
            const j=stack.pop()
            if(pair[words[j]]!==w)error=tr('括号未匹配','Unmatched bracket')
            else {matches[i]=j;matches[j]=i}
        }
        if(stack.length>192||words.length>180000){
            error=tr('代码嵌套或文件过大','Nesting too deep or file too large');break
        }
    }
    const w=words,n=w.length
    if(stack.length&&!error)error=tr('括号未闭合','Unclosed bracket')
    for(const i of stack)matches[i]=n
    let budget=24*n+1000
    const after=i=>matches[i]>i?matches[i]+1:i+1
    const bodyEnd=(i,depth=0)=>{
        if(depth>96){error=tr('嵌套语句过深','Statements nested too deeply');return n}
        if(w[i]==='{')return after(i)
        if(['if','while','for','switch'].includes(w[i])&&w[i+1]==='('){
            const last=bodyEnd(after(i+1),depth+1)
            return w[i]==='if'&&w[last]==='else'?bodyEnd(last+1,depth+1):last
        }
        if(w[i]==='do')return after(bodyEnd(i+1,depth+1)+1)+1
        /** Expression lambdas can end inside a call, an array, or a conditional. */
        let level=0
        for(let p=i;p<n;p=after(p)){
            if(--budget<0){error=tr('表达式过长','Expression too long');return n}
            if(w[p]==='?')level++
            if(w[p]===':'&&level--===0)return p
            if([';',',',')',']','}'].includes(w[p]))return p+(w[p]===';')
        }
        return n
    }
    const add=(start,end,kind,extra={})=>{
        if(start<end)regions.push({start,end,kind,...extra})
    }
    function declare(i,role,visible=i){
        if(!identifier(w[i]))error=tr('请先补全声明','Complete the declaration first')
        else names.set(i,{i,role,visible})
    }
    const bodies=new Set(),functions=new Map()
    for(let i=0;i<n;i++){
        const word=w[i]
        if(word==='define'&&w[i+1]==='(')macros.add(w[i+2]?.slice(1,-1))
        if(word==='var'||word==='const'&&w[i-1]!=='var'){
            const k=['const','static'].includes(w[i+1])?i+2:i+1
            if(w[k+1]==='('){
                functions.set(k+1,k)
                declare(k,'function')
            }else if(w[k+1]==='='){
                const role=word==='const'||w[i+1]==='const'?'constant':'variable'
                declare(k,role,bodyEnd(k+2))
            }else if(w[k+1]!=='in')error=tr('请先补全声明','Complete the declaration first')
        }
        if(word==='implement'){
            let k=i+1
            while(identifier(w[k])||['.','::'].includes(w[k]))k++
            if(w[k]==='(')functions.set(k,k-1)
        }
        if(word==='('&&matches[i]){
            const last=matches[i],id=functions.get(i)
            let p=last+1
            if(id!==undefined&&w[p]==='extends'){
                p++
                while(identifier(w[p])||w[p]==='.'||w[p]===',')p++
            }
            if(w[p]!=='=>')continue
            const head=p+1
            if(w[head]==='{')bodies.add(head)
            const end=bodyEnd(head)
            add(i+1,end,id===undefined?'lambda':'function',{id,head,params:last-i-1})
            for(let a=i+1;a<last;a+=2){
                if(a+1<last&&w[a+1]!==','){error=tr('形参列表不完整','Incomplete parameters');break}
                declare(a,'parameter',last+1)
            }
        }
        if(word==='{'&&!bodies.has(i))add(i,after(i),'block')
        if(word==='for'&&w[i+1]==='('){
            const body=after(i+1)
            add(i+2,bodyEnd(body),'loop')
            for(let a=i+2;a<Math.min(body,i+5);a++)if(w[a+1]==='in')declare(a,'iteration',body)
        }
        if(['if','while','for','else','do'].includes(word)){
            const body=word==='else'||word==='do'?i+1:after(i+1)
            if(['var','const','define'].includes(w[body]))add(body,bodyEnd(body),'block')
        }
        if(word==='switch'&&w[i+1]==='('){
            const first=after(i+1)
            let start
            for(let p=first+1;p<matches[first];p=after(p)){
                if(w[p]!=='case'&&w[p]!=='default')continue
                if(start)add(start,p,'branch')
                start=p+1
            }
            if(start)add(start,matches[first],'branch')
        }
    }
    /** Bid treats a declaration-only outer function as an object. Keep its
     * members out of local refactors, even when they are used unqualified. */
    for(const r of regions){
        if(r.kind!=='function'||w[r.head]!=='{'||w[r.id]==='main'||r.params)continue
        let k=r.head+1
        const end=matches[r.head]
        for(;k<end;){
            while(w[k]==='private'||w[k]==='export')k++
            if(w[k]==='@'){
                k+=2
                while(w[k]==='.')k+=2
                if(w[k]==='(')k=after(k)
                continue
            }
            if(!['var','const','define'].includes(w[k]))break
            const id=['static','const'].includes(w[k+1])?k+2:k+1
            if(w[id+1]==='='){k=names.get(id)?.visible||end;continue}
            let p=k+1
            while(p<end&&w[p]!==';'&&w[p]!=='=>')p=after(p)
            k=w[p]==='=>'?bodyEnd(p+1):p+1
        }
        if(k>=end)r.kind='object'
    }
    regions.sort((a,b)=>a.start-b.start||b.end-a.end)
    return {words,offsets,matches,regions,names,macros,bodyEnd,error}
}
