import {autocompletion,hoverTooltip,snippetCompletion,syntaxTree,completionStatus,acceptCompletion} from './vendor.js'
import {tr,act,el,span,ext,state as S,file,label,guard} from './core.js'
import {scopeIndex} from './bid-scope.js'
import {index,scripts,members,target,modulePath} from './symbols.js'
import {keywords,builtins,tmlWords} from './bid.js'
import {standardNames} from './standard.js'

const templates=[
    ['fn',tr('函数','Function'),'var ${name}(${args}) => {\n\t${}\n}'],
    ['init',tr('游戏初始化','Game setup'),'var init(folder) => {\n\t${}\n}'],
    ['step',tr('固定逻辑步','Fixed update'),'var step(command) => {\n\t${}\n\treturn true;\n}'],
    ['import',tr('导入模块','Imported modules'),'private var ${module}=import("${path}");'],
    ['for',tr('区间循环','Range loop'),'for (${i} in 0..${end}) {\n\t${}\n}'],
    ['forin',tr('遍历','For each'),'for (${item} in ${items}) {\n\t${}\n}'],
    ['if',tr('条件','Condition'),'if (${condition}) {\n\t${}\n}'],
    ['main',tr('游戏入口','Game entry point'),'var main() => {\n\t${}\n\treturn 0;\n}'],
    ['print',tr('调试输出','Debug output'),'print("${message}\\n");'],
    ['watch',tr('脚本检查点','Script checkpoints'),'if (import("tenon.engine.debug.script").tracking("${point}")) {\n\t'+
        'import("tenon.engine.debug.script").mark("${point}","${file}",${0},import("std.json").object());\n}']
].map(([label,detail,snippet])=>snippetCompletion(snippet,{label,detail,type:'snippet',boost:5}))
function from(symbol) {
    return {label:symbol.name,type:symbol.type,detail:symbol.signature!==symbol.name?
        symbol.signature.slice(symbol.name.length)+(symbol.overloads?.length>1?'  +'+(symbol.overloads.length-1):''):symbol.owner||symbol.import||'',
        info:symbol.detail+'\n'+label(symbol.path)+' · '+symbol.line,boost:2}
}
function completions(ctx) {
    const tab=S.tabs.find(t=>t.cm===ctx.state)||S.tab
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
            const symbols=scopeIndex(index(path)).visible(start)
            options.push(...[...symbols.values()].map(from))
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
    const tab=S.tabs.find(t=>t.cm===view.state)
    if(tab?.kind!=='script')return null
    const symbol=target(tab.path,pos)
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
export function definition(pos,beside=false) {
    const tab=S.tab
    if(tab?.kind!=='script')return false
    const symbol=target(tab.path,pos??tab.cm.selection.main.head)
    if(!symbol||!file(symbol.path))return false
    if(beside&&!S.playing)guard(act.showDefinition)(symbol)
    else guard(act.goto)(symbol.path,symbol.line,symbol.column||1)
    return true
}
