/** Bid 0.5.0 and TML. Matching and indentation use the same tokens as the renderer. */
import {StreamLanguage, HighlightStyle, tags as t, syntaxHighlighting, foldService, syntaxTree} from './vendor.js'
export const keywords='var const static true false if else for while do break continue return in switch case default implement define extends'.split(' ')
export const builtins='import print num double str bool typeof sizeof'.split(' ')
export const tmlWords='level entity type material model camera group sky sun point light spot rect cube box bevel sphere plane cylinder ring torus'.split(' ')
const tokenTable={decl:t.definition(t.variableName),member:t.propertyName,call:t.function(t.variableName),
    fn:t.definition(t.function(t.variableName)),type:t.typeName,ann:t.annotation,integer:t.integer,escape:t.escape,
    lit:t.bool,logic:t.controlKeyword,kw:t.definitionKeyword,builtin:t.standard(t.variableName),identifier:t.variableName,
    text:t.string,remark:t.comment,format:t.special(t.string),op:t.operator,dot:t.punctuation,brace:t.bracket}
export const theme=syntaxHighlighting(HighlightStyle.define([
    {tag:[t.keyword,t.definitionKeyword,t.modifier],class:'tok-keyword'},
    {tag:[t.controlKeyword,t.operatorKeyword],class:'tok-control'},
    {tag:[t.variableName,t.name,t.labelName],class:'tok-name'},
    {tag:[t.definition(t.variableName)],class:'tok-definition'},
    {tag:[t.function(t.variableName),t.function(t.propertyName)],class:'tok-call'},
    {tag:t.definition(t.function(t.variableName)),class:'tok-function'},
    {tag:[t.typeName,t.className,t.namespace,t.tagName],class:'tok-type'},
    {tag:[t.standard(t.variableName),t.annotation,t.meta],class:'tok-builtin'},
    {tag:[t.number,t.bool,t.null,t.atom,t.literal],class:'tok-number'},
    {tag:[t.string,t.regexp,t.character,t.attributeValue,t.url],class:'tok-string'},
    {tag:[t.escape,t.special(t.string)],class:'tok-escape'},
    {tag:[t.propertyName,t.attributeName],class:'tok-property'},
    {tag:t.comment,class:'tok-comment'},
    {tag:[t.bracket,t.operator,t.punctuation],color:'#bec4d0'},
    {tag:t.invalid,color:'#ff717a',textDecoration:'underline'},
    {tag:t.heading,color:'#ffb789',fontWeight:'bold'}
]))
function string(s,ctx) {
    if(s.eat('\\')){
        if(!s.eol())s.next()
        if(s.eol())ctx.quote=''
        return 'escape'
    }
    if(ctx.quote==='"'&&s.match(/^\{(?:num|double|str|bool|char)\}/))return 'format'
    while(!s.eol()){
        const c=s.next()
        if(c===ctx.quote){ctx.quote='';break}
        if(s.peek()==='\\'||s.peek()==='{')break
    }
    if(s.eol())ctx.quote=''
    return 'text'
}
function parser(tml) {
    return StreamLanguage.define({
        name:tml?'TML':'Bid',tokenTable,
        languageData:{commentTokens:tml?{line:'#'}:{line:'//',block:{open:'/*',close:'*/'}},
            closeBrackets:{brackets:['(','[','{','"',"'"]},indentOnInput:/^\s*[\]\)}]$/},
        startState:()=>({comment:false,quote:'',depth:0,decl:false,dot:false}),
        indent:(ctx,rest,cx)=>Math.max(0,ctx.depth-Number(/^\s*[\]\)}]/.test(rest)))*cx.unit,
        token(s,ctx) {
            if(ctx.quote)return string(s,ctx)
            if(s.eatSpace())return null
            if(ctx.comment||!tml&&s.match('/*')) {
                ctx.comment=true
                while(!s.eol()){
                    if(s.match('*/')){ctx.comment=false;break}
                    s.next()
                }
                return 'remark'
            }
            if(s.match('//')||tml&&s.match('#')){s.skipToEnd();return 'remark'}
            const decl=ctx.decl,dot=ctx.dot
            ctx.dot=ctx.decl=false
            if(s.match(/^["']/)){ctx.quote=s.current();if(s.eol())ctx.quote='';return 'text'}
            if(s.match(/^@[a-zA-Z_]\w*/))return 'ann'
            if(s.match(/^(?:0x[\da-f]+|0b[01]+|0o[0-7]+|\d+(?:\.\d+)?(?:e[+-]?\d+)?)/i))return 'integer'
            if(s.match(/^[a-zA-Z_]\w*/)){
                const word=s.current()
                const call=!!s.match(/^\s*\(/,false)
                if(tml) {
                    ctx.decl=['entity','level'].includes(word)
                    return ctx.decl?'kw':decl?'fn':s.match(/^\s*=/,false)?'member':'type'
                }
                if(dot)return call?'call':'member'
                if(['true','false','null'].includes(word))return 'lit'
                if(['var','const','static'].includes(word)){ctx.decl=true;return 'kw'}
                if(decl)return call?'fn':'decl'
                if(['private','export'].includes(word)&&s.match(/^\s+(?:var|const|define|@)/,false))return 'kw'
                if(keywords.includes(word))return 'logic'
                if(builtins.includes(word)&&call)return 'builtin'
                return /^[A-Z]/.test(word)?'type':call?'call':'identifier'
            }
            if(s.match(/^(?:\.\.=?|=>|[=<>!]=|&&|\|\||[-+*\/%<>=!?:&|^~])/))return 'op'
            const c=s.next()
            if('{[('.includes(c)){ctx.depth++;return 'brace'}
            if('}])'.includes(c)){ctx.depth=Math.max(0,ctx.depth-1);return 'brace'}
            ctx.dot=c==='.'
            return 'dot'
        }
    })
}
export const bid=parser(false),tml=parser(true)
export const fold=foldService.of((state,from,to)=>{
    let open=-1,depth=0
    const tree=syntaxTree(state)
    /** StreamLanguage may coalesce adjacent punctuation. Ignore braces in comments/strings. */
    for(let i=from;i<Math.min(state.doc.length,from+130000);i++){
        if(open===-1&&i>=to)return null
        const c=state.doc.sliceString(i,i+1)
        if(c!=='{'&&c!=='}')continue
        const node=tree.resolveInner(i,1)
        if(/remark|text|escape|format|comment|string/i.test(node.name)){i=node.to-1;continue}
        if(c==='{'){if(depth++===0)open=i}
        else if(open>=0&&--depth===0){
            if(i>to)return {from:open+1,to:i}
            open=-1
        }
    }
    return null
})
