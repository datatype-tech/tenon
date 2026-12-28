import {autocompletion,hoverTooltip,snippetCompletion,syntaxTree,completionStatus,acceptCompletion} from './vendor.js'
import {act,el,span,ext,state as S,file,label,guard} from './core.js'
import {index,contextAt,scripts,members,target,modulePath} from './symbols.js'
import {keywords,builtins,tmlWords} from './bid.js'
import {standardNames} from './standard.js'

const templates=[
    ['fn','函数','var ${name}(${args}) => {\n\t${}\n}'],
    ['init','游戏初始化','var init(folder) => {\n\t${}\n}'],
    ['step','固定逻辑步','var step(command) => {\n\t${}\n\treturn true;\n}'],
    ['import','导入模块','private var ${module}=import("${path}");'],
    ['for','区间循环','for (${i} in 0..${end}) {\n\t${}\n}'],
    ['forin','遍历','for (${item} in ${items}) {\n\t${}\n}'],
    ['if','条件','if (${condition}) {\n\t${}\n}'],
    ['main','游戏入口','var main() => {\n\t${}\n\treturn 0;\n}'],
    ['print','调试输出','print("${message}\\n");'],
    ['watch','脚本检查点','if (import("tenon.engine.debug.script").tracking("${point}")) {\n\t'+
        'import("tenon.engine.debug.script").mark("${point}","${file}",${0},import("std.json").object());\n}']
].map(([label,detail,snippet])=>snippetCompletion(snippet,{label,detail,type:'snippet',boost:5}))
function from(symbol) {
    return {label:symbol.name,type:symbol.type,detail:symbol.signature!==symbol.name?
        symbol.signature.slice(symbol.name.length)+(symbol.overloads?.length>1?'  +'+(symbol.overloads.length-1):''):symbol.owner||symbol.import||'',
        info:symbol.detail+'\n'+label(symbol.path)+' · '+symbol.line,boost:2}
}
function completions(ctx) {
    const tab=S.tab
    if(!tab)return null
    const path=tab.path
    const mod=ctx.matchBefore(/import\s*\(\s*"[\w.]*$/)
    if(mod&&ext(path)==='bid') {
        const options=scripts(true).filter(s=>s!==path).map(s=>({label:modulePath(s),type:'namespace'}))
        for(const name of standardNames())
            options.push({label:name,type:'namespace'})
        return {from:mod.from+mod.text.indexOf('"')+1,options,validFor:/^[\w.]*$/}
    }
    const node=syntaxTree(ctx.state).resolveInner(ctx.pos,-1)
    if(/remark|text|escape|format|comment|string/i.test(node.name)){
        if(!ctx.explicit)return null
        const part=ctx.matchBefore(/[^"'\s]*$/)
        return {from:part?.from??ctx.pos,options:[...S.files.values()].filter(f=>f.path.startsWith('assets/')&&f.kind!=='dir')
            .map(f=>({label:f.path.slice(7),type:'property'}))}
    }
    const word=ctx.matchBefore(/[a-zA-Z_]\w*$/)
    const start=word?.from??ctx.pos
    const before=ctx.state.sliceDoc(Math.max(0,start-250),start)
    if(!word&&!ctx.explicit&&!/[.:]$/.test(before))return null
    const options=[]
    if(ext(path)==='tnm'){
        options.push(...tmlWords.map(label=>({label,type:'keyword'})))
        for(const name of ['pos','rot','size','src','target','direction','color','metallic','roughness','transmission',
            'ior','intensity','exposure','aperture','fov','focus','environment','emission','normal_map','albedo_map'])
            options.push({label:name,type:'property'})
        options.push(snippetCompletion('entity ${Name} { type=${box}; pos=${0,0.5,0}; }',{label:'entity',type:'snippet'}))
        for(const obj of S.scene?.nodes||[])options.push({label:obj.name,type:'variable'})
    }else{
        const fields=members(path,before,start)
        if(fields)options.push(...fields.map(from))
        else {
            const owner=contextAt(path,start)
            const locals=index(path).symbols.filter(s=>s.depth===0||s.owner===owner?.name||s.from<start&&
                s.from>=owner?.from&&s.end<=owner?.end)
            const seen=new Set()
            for(const symbol of locals.reverse())if(!seen.has(symbol.name)){options.push(from(symbol));seen.add(symbol.name)}
            options.push(...templates,...[...keywords,'private','export','null'].map(label=>({label,type:'keyword'})),
                ...builtins.map(label=>({label,type:'function',detail:'Bid'})))
        }
    }
    return {from:start,options,validFor:/^\w*$/}
}
export const completion=autocompletion({override:[completions],activateOnTyping:true,maxRenderedOptions:36,
    activateOnTypingDelay:100,icons:true})
export function completeTab(view) {
    if(completionStatus(view.state)==='active')return acceptCompletion(view)
    return false
}
export const hints=hoverTooltip((view,pos)=>{
    if(S.tab?.kind!=='script')return null
    const symbol=target(S.tab.path,pos)
    if(!symbol)return null
    const range=view.state.wordAt(pos)
    if(!range)return null
    return {pos:range.from,end:range.to,above:true,create(){
        const dom=el('div','symbol-tip stack')
        dom.append(el('code','',symbol.detail||symbol.signature||symbol.name),
            span(label(symbol.path)+'  ·  '+symbol.line+'   F12','small muted'))
        dom.onclick=guard(()=>act.goto(symbol.path,symbol.line,symbol.column||1))
        return {dom}
    }}
},{hoverTime:420})
export function definition(pos) {
    const tab=S.tab
    if(tab?.kind!=='script')return false
    const symbol=target(tab.path,pos??tab.cm.selection.main.head)
    if(!symbol||!file(symbol.path))return false
    guard(act.goto)(symbol.path,symbol.line,symbol.column||1)
    return true
}
