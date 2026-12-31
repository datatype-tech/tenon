import {tr} from './project-language.js'
import {partition} from './bid-blocks.js'

/** File-local resolution only. Calls through an arbitrary expression cannot
 * be resolved without the compiler's specializations. */
const reserved=new Set(('var const static true false if else for while do break continue return in switch case default '+
    'implement define extends import null this main init export private print num double str bool typeof sizeof').split(' '))
const lexical=new WeakMap()
function floor(offsets,pos){
    let lo=0,hi=offsets.length
    while(lo<hi){
        const mid=(lo+hi)>>>1
        if(offsets[mid]<=pos)lo=mid+1
        else hi=mid
    }
    return lo-1
}
export function scopeIndex(info){
    if(lexical.has(info))return lexical.get(info)
    const {text,path}=info
    const {words:w,offsets,matches,regions,names,macros,bodyEnd,error}=partition(text)
    const root={kind:'file',bindings:new Map(),start:0,end:w.length}
    const byOffset=new Map(info.symbols.map(s=>[s.from,s]))
    const lines=[0],contexts=[]
    for(let p=0;(p=text.indexOf('\n',p)+1);)lines.push(p)
    function point(from){
        const row=floor(lines,from)
        return {path,from,line:row+1,column:from-lines[row]+1}
    }
    let scope=root,at=0,problem=error
    for(let i=0;i<w.length;i++){
        while(scope.parent&&scope.end<=i)scope=scope.parent
        while(regions[at]?.start===i){
            const child=regions[at++]
            if(child.end>scope.end)problem=tr('作用域不完整','Incomplete scope')
            child.bindings=new Map()
            child.parent=scope
            scope=child
        }
        contexts.push(scope)
        const d=names.get(i)
        if(!d)continue
        const pos=point(offsets[i])
        const name=w[i]
        if(scope.bindings.has(name))problem=tr('同一作用域内有重名声明 · ','Duplicate declaration in scope · ')+name
        const prior=byOffset.get(pos.from)
        const kind={iteration:tr('循环变量','Loop variable'),parameter:tr('参数','Parameter'),constant:tr('常量','Constant'),function:tr('函数','Function')}[d.role]||tr('变量','Variables')
        const decl=['static','const'].includes(w[i-1])&&w[i-2]==='var'?i-2:i-1
        const modulePrivate=scope===root&&w[decl-1]==='private'&&name!=='main'
        d.end=d.visible
        d.public=scope===root&&!modulePrivate&&name!=='main'
        d.exported=scope===root&&w[decl-1]==='export'
        const local=scope!==root&&scope.kind!=='object'
        d.scope=scope
        d.name=name;d.kind=modulePrivate?tr('私有','Private ')+kind:kind
        d.eligible=local||modulePrivate
        if(!local)d.visible=0
        d.symbol=prior||{name,...pos,signature:name,type:d.role==='constant'?'constant':'variable',
            owner:w[scope.id]||kind,detail:d.kind+'  '+name}
        scope.bindings.set(name,d)
    }
    const member=i=>['.','::','@'].includes(w[i-1])
    function resolve(ctx,name,i){
        for(;ctx;ctx=ctx.parent){
            const d=ctx.bindings.get(name)
            if(d&&d.visible<=i)return d
        }
    }
    function binding(i) {
        if(names.has(i))return names.get(i)
        if(member(i))return
        return resolve(contexts[i],w[i],i)
    }
    function token(pos){
        let i=floor(offsets,pos)
        if(offsets[i]===pos&&!/^[A-Za-z_]/.test(w[i])&&i>0)i--
        if(i>=0&&pos<=offsets[i]+w[i].length&&/^[A-Za-z_]/.test(w[i]))return i
        return -1
    }
    function visible(pos){
        let i=floor(offsets,pos)
        if(i>=0&&pos>=offsets[i]+w[i].length&&[';','}'].includes(w[i]))i++
        const result=new Map()
        for(let c=contexts[i]||root;c;c=c.parent){
            for(const [name,d] of c.bindings)if(d.visible<=i&&!result.has(name))result.set(name,d.symbol)
        }
        return result
    }
    function focus(pos,allowRoot=false){
        const i=token(pos)
        if(i<0||member(i))return
        const item=binding(i)
        if(!item)return
        const name=item.name,sites=[],captures=[]
        let reason=problem
        if(!item.eligible&&!(allowRoot&&item.public))reason=tr('公开接口和对象成员需要检查调用方','Review callers of public APIs and object members')
        else if(reserved.has(name)||macros.has(name))reason=tr('保留名称或宏不支持局部改名','Local rename is unavailable for reserved names or macros')
        for(let j=0;j<w.length;j++){
            if(w[j]!==name||binding(j)!==item)continue
            /** In init(value), Bid can treat the LHS of value=value as
             * this.value. An explicit receiver removes that ambiguity. */
            if(item.role==='parameter'&&w[item.scope.id]==='init'&&w[j+1]==='=')
                reason=tr('请先把构造器赋值写成 this.','Rewrite the constructor assignment as this.')+name+' = '+name
            if(w[j-1]==='&'&&w[j-2]!=='&'){
                let open=j-2
                while(w[open]===',')open-=3
                const params=matches[open]+1
                if(w[open]==='['&&w[params]==='(')captures.push(w.slice(params+1,matches[params]))
            }
            const from=offsets[j]
            sites.push({...point(from),to:from+name.length,isDeclaration:j===item.i})
        }
        function conflict(next){
            if(reason)return reason
            if(!/^[A-Za-z_]\w*$/.test(next))return tr('名字以英文字母或下划线开头，可包含数字','Start with a letter or underscore. Digits are allowed after the first character.')
            if(next===name)return tr('请输入新名称','Enter a new name')
            if(reserved.has(next)||macros.has(next))return tr('请避开关键字、保留名称和宏','Avoid keywords, reserved names and macros')
            if(captures.some(group=>group.includes(next)))return tr('闭包的参数已经使用 ','Closure parameter already uses ')+next
            if(item.role==='parameter'&&w[item.scope.id]==='init'&&item.scope.parent?.bindings.has(next))
                return tr('构造器字段已使用 ','Constructor field already uses ')+next
            if(item.scope.bindings.has(next))return tr('当前作用域已有 ','Already defined in scope · ')+next
            /** Check both directions. The new name must neither shadow a
             * reference to an outer name nor be captured by a nested scope. */
            for(let j=item.scope.start;j<item.scope.end;j++){
                if(j===item.i||j<item.visible||member(j)||names.has(j))continue
                const current=w[j]
                if(current!==name&&current!==next)continue
                if(current===name&&binding(j)!==item)continue
                let inner=false
                for(let c=contexts[j];c&&c!==item.scope;c=c.parent){
                    const d=c.bindings.get(next)
                    if(d&&d.visible<=j){inner=true;break}
                }
                if((current===name)===inner)return tr('第 ','Line ')+point(offsets[j]).line+tr(' 行会引用另一个 ',' would reference another ')+next
            }
            return ''
        }
        return {item,sites,reason,conflict}
    }
    const data={regions,bodyEnd,indexAt:pos=>floor(offsets,pos),problem,visible,focus,point,token,binding,names,contexts,offsets,words:w,root,matches,macros}
    lexical.set(info,data)
    return data
}
