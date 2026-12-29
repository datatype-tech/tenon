import {act,state as S,$,base,el,span,btn,demo,on,source} from './core.js'
import {locate} from './bid-statements.js'
import {lineOptions} from './source-options.js'
import {installSource,remove,resume,toggle,visibleStop} from './source-session.js'
import {redrawProbes} from './editor.js'

function snapshot(node){
    const p=S.hold||S.lastStop
    node.replaceChildren()
    node.hidden=!p
    if(!p)return
    const title=el('div','row')
    const name=base(p.path)+':'+p.line
    const label=S.hold?'语句已暂停':p.pause?'上次暂停':'正在观察'
    title.append(span(label,'fill'),span(p.owner+'()','truncate muted'))
    const where=btn(null,'打开 '+p.path,()=>act.goto(p.path,p.line,p.column),name,'source-jump')
    const sourceLine=el('code','source-code truncate',p.snippet)
    sourceLine.title=p.snippet
    node.append(title,where,sourceLine)
    if(S.hold&&!visibleStop(p.path,source(p.path)))node.append(span('当前草稿与运行时源码不同','small error'))
    if(S.hold){
        const actions=el('div','row')
        actions.append(btn('Play','继续 · F6',()=>resume(),'继续','solid',13),
            btn('StepForward','单步 · F10',()=>resume(true),'单步','solid',13))
        node.append(actions)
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
        node.append(row)
    }
    if(!Object.keys(p.values).length)node.append(span('右键断点可添加变量 · Alt F9','small muted'))
}
function rows(){
    const root=$('source-points'),list=S.debug.statements
    if(!root)return
    root.replaceChildren()
    const header=el('div','row')
    header.append(el('h3','fill','语句断点'),span(list.length+' · F9','small muted'))
    root.append(header)
    for(const rule of list){
        const loc=locate(rule)
        const row=el('div','row source-entry')
        const badge=btn('CircleDot',rule.watch?'切换到断点':'切换到观察',loc?()=>toggle(loc,!rule.watch):null,'','square '+(rule.watch?'watch':'break'),14)
        const dest=loc||rule
        const jump=btn(null,'转到 '+rule.path,()=>act.goto(rule.path,dest.line,dest.column),
            base(rule.path)+':'+dest.line,'probe-open fill')
        const vars=rule.values.map(([key])=>key).join(' · ')
        const info=(rule.skip?'跳过 '+rule.skip+' 次 · ':'')+(vars||rule.owner+'()')
        jump.append(span(loc?info:'源码已更改，请移除此断点','truncate small '+(loc?'muted':'error')))
        const config=btn('Settings2','配置变量与命中次数',loc?()=>lineOptions(loc,rule):null,'','square',14)
        config.disabled=!loc
        row.append(badge,jump,config,btn('X','移除语句断点',()=>remove(rule),'','square',14))
        root.append(row)
    }
    if(!list.length)root.append(el('small','','在 Bid 函数内按 F9 或点行号左侧。Alt F9 选择观察变量。'))
}
export function sourcePane(pane){
    if(demo)return
    const watch=el('div','stack source-card'),list=el('div','stack')
    watch.id='source-snapshot';list.id='source-points'
    pane.append(watch,list)
    snapshot(watch)
    // debugPane is sometimes still detached.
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
