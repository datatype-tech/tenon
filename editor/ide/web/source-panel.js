import {tr,act,state as S,$,base,el,span,btn,demo,on,source} from './core.js'
import {locate} from './bid-statements.js'
import {lineOptions} from './source-options.js'
import {installSource,remove,resume,toggle,visibleStop} from './source-session.js'
import {redrawProbes} from './editor.js'
import {variableActions} from './source-edit.js'

function callStack(node,p){
    const details=el('details','source-stack')
    details.open=p.stack.length>1
    details.append(el('summary','',tr('调用栈 · ','Call stack · ')+p.depth))
    for(const [i,site] of p.stack.entries()){
        const button=btn(null,site.path+':'+site.line+' · '+site.snippet,()=>act.openFrame(site),
            site.owner+'()','frame-jump',13)
        button.append(span(base(site.path)+':'+site.line,'muted truncate'))
        if(!i)button.setAttribute('aria-current','step')
        details.append(button)
    }
    if(p.depth>p.stack.length)details.append(span(tr('仅显示最近可定位的 ','Showing up to ')+p.stack.length+tr(' 层',' recent frames'),'small muted'))
    node.append(details)
}

function snapshot(node){
    const p=S.hold||S.lastStop
    node.replaceChildren()
    node.hidden=!p
    if(!p)return
    const title=el('div','row')
    const name=base(p.path)+':'+p.line
    const label=S.hold?tr('语句已暂停','Paused'):p.pause?tr('上次暂停','Last pause'):tr('正在观察','Watching')
    title.append(span(label,'fill'),span(p.owner+'()','truncate muted'))
    const where=btn(null,tr('打开 ','Open ')+p.path,()=>act.goto(p.path,p.line,p.column),name,'source-jump')
    const sourceLine=el('code','source-code truncate',p.snippet)
    sourceLine.title=p.snippet
    node.append(title,where,sourceLine)
    if(S.hold&&!visibleStop(p.path,source(p.path)))node.append(span(tr('当前草稿与运行时源码不同','The draft differs from the running source'),'small error'))
    if(S.hold){
        const actions=el('div','row')
        actions.append(btn('Play',tr('继续 · F6','Continue · F6'),()=>resume(),tr('继续','Continue'),'solid',13),
            btn('StepForward',tr('单步 · F10','Step · F10'),()=>resume(true),tr('单步','Step'),'solid',13))
        const calls=el('div','row')
        calls.append(btn('ArrowRight',tr('步过函数调用 · Ctrl F10','Step over call · Ctrl F10'),()=>resume('over'),tr('步过','Step over'),'solid',13),
            btn('ArrowLeft',tr('跳出当前调用 · Shift F10','Step out · Shift F10'),()=>resume('out'),tr('跳出','Step out'),'solid',13))
        node.append(actions,calls)
        callStack(node,p)
    }
    for(const [name,value] of Object.entries(p.values)){
        const row=el('div','row sample-value')
        const text=JSON.stringify(value)
        const key=span(name,'truncate')
        key.title=name
        const compact=typeof value==='number'&&!Number.isInteger(value)?Number(value.toPrecision(8)).toString():text
        const code=el('code','',compact)
        code.title=text
        if(text!==compact){
            code.tabIndex=0;code.classList.add('precise')
            code.onclick=()=>{code.textContent=code.textContent===text?compact:text}
            code.onkeydown=e=>{if(e.key==='Enter')code.click()}
        }
        row.append(key,code)
        variableActions(row,p,name)
        node.append(row)
    }
    if(!Object.keys(p.values).length)node.append(span(tr('右键断点可添加变量 · Alt F9','Right-click a breakpoint to add variables · Alt F9'),'small muted'))
}
function rows(){
    const root=$('source-points'),list=S.debug.statements
    if(!root)return
    root.replaceChildren()
    const header=el('div','row')
    header.append(el('h3','fill',tr('语句断点','Statement breakpoints')),span(list.length+' · F9','small muted'))
    root.append(header)
    for(const rule of list){
        const loc=locate(rule)
        const row=el('div','row source-entry')
        const badge=btn('CircleDot',rule.watch?tr('切换到断点','Switch to breakpoint'):tr('切换到观察','Switch to watch'),loc?()=>toggle(loc,!rule.watch):null,'','square '+(rule.watch?'watch':'break'),14)
        const dest=loc||rule
        const jump=btn(null,tr('转到 ','Go to ')+rule.path,()=>act.goto(rule.path,dest.line,dest.column),
            base(rule.path)+':'+dest.line,'probe-open fill')
        const vars=rule.values.map(([key])=>key).join(' · ')
        const info=(rule.condition?rule.condition+' · ':'')+(rule.skip?tr('跳过 ','Skipping ')+rule.skip+tr(' 次 · ',' times · '):'')+(vars||rule.owner+'()')
        jump.append(span(loc?info:tr('源码已更改，请移除此断点','Source changed. Remove this breakpoint.'),'truncate small '+(loc?'muted':'error')))
        const config=btn('Settings2',tr('配置变量与命中次数','Variables and hit count'),loc?()=>lineOptions(loc,rule):null,'','square',14)
        config.disabled=!loc
        row.append(badge,jump,config,btn('X',tr('移除语句断点','Remove statement breakpoint'),()=>remove(rule),'','square',14))
        root.append(row)
    }
    if(!list.length)root.append(el('small','',tr('在 Bid 函数内按 F9 或点行号左侧。Alt F9 选择观察变量。','Press F9 in a Bid function or click beside a line number. Alt F9 selects variables to watch.')))
}
export function sourcePane(pane){
    if(demo)return
    const watch=el('div','stack source-card'),list=el('div','stack')
    watch.id='source-snapshot';list.id='source-points'
    pane.append(watch,list)
    snapshot(watch)
    /** debugPane is sometimes still detached. */
    queueMicrotask(rows)
}
export function startStatements(){
    installSource()
    act.lineOptions=lineOptions
    const refresh=()=>{if($('source-snapshot'))snapshot($('source-snapshot'))}
    on('statement',refresh)
    on('breakpoints',()=>{redrawProbes();rows()})
    on('suspended',()=>{redrawProbes();refresh()})
    on('change',()=>{if($('source-points')){rows();refresh()}})
}
