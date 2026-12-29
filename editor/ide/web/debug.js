import {$,act,state as S,el,btn,span,input,setting,base,on,toast,debounce} from './core.js'
import {sourcePane,startStatements} from './source-panel.js'
import {group,heading,pair} from './properties.js'
import {projectPoints,selectedMode,toggleAtCursor} from './checkpoints.js'
import {watchSession,sampleInfo} from './snapshots.js'
import {redrawProbes} from './editor.js'

let options
export const debugOptions=()=>options
export function playerInspector(root) {
    heading(root,'Gamepad2','游戏试玩','运行时检查器')
    const box=group(root,'Activity','运行状态')
    box.id='live-values'
    const buttons=el('div','row wrapping')
    buttons.append(btn('Bug','F3',()=>act.send('stats'),'游戏面板','solid',14),
        btn('Download','导出运行轨迹',()=>act.send('trace'),'轨迹','solid',14))
    const body=group(root,'Bug','脚本检查点')
    const sample=el('div','sample stack')
    sample.id='live-sample'
    body.append(sample,btn('Settings2','调试选项',()=>act.side('debug'),'调试选项','solid',14),buttons)
    sampleInfo(sample)
    stats()
}
function stats(){
    const root=$('live-values')
    if(!root)return
    root.replaceChildren()
    const s=S.stats
    if(!s){root.append(span('等待首帧…','muted'));return}
    pair(root,'渲染器',s.renderer||'准备中')
    pair(root,'分辨率',s.width+' × '+s.height)
    if(s.rays)pair(root,'采样宽度',s.rays+' px'+(s.aa?' · '+s.aa.toUpperCase():''))
    if(s.triangles)pair(root,'三角形',Number(s.triangles).toLocaleString())
    if(s.retainedTriangles!==undefined)pair(root,'复用三角形',Number(s.retainedTriangles).toLocaleString())
    pair(root,'游戏帧',s.frames||0)
    pair(root,'运行',s.paused?'暂停':'进行中')
    if(s.paused&&+s.submitted>+(s.completed||0))pair(root,'光追任务','等待当前画面完成')
    if(s.workers)pair(root,'工作线程',s.workers)
    if(s.status)root.append(span(s.status,'small muted'))
}
// Same small grammar as engine/debug/rule.bid. Conditions compare one
// scalar, never evaluate an expression in the page.
function validRule(){
    if(options.mode==='off')return true
    if(new TextEncoder().encode(options.rule).length>256)return false
    const test=options.rule.match(/^([\w.-]{1,80})(?::([\w.-]{1,80})(==|!=|>=|<=|>|<)(.+))?$/)
    if(!test)return false
    if(!test[2])return true
    try{
        const value=JSON.parse(test[4])
        return Number.isFinite(value)||(['==','!='].includes(test[3])&&['boolean','string'].includes(typeof value))
    }catch{return false}
}
function redraw(){
    redrawProbes()
    const list=$('probe-list')
    if(!list)return
    const select=$('debug-pane').querySelector('select'),rule=$('debug-pane').querySelector('input[type=text]')
    select.value=options.mode
    rule.disabled=options.mode==='off'
    if(document.activeElement!==rule)rule.value=options.rule
    rule.setAttribute('aria-invalid',!validRule())
    $('invalid-rule').hidden=validRule()
    list.replaceChildren()
    for(const {point,path,line,column} of projectPoints()){
        const row=el('div','row')
        const state=selectedMode(point)
        const button=btn('CircleDot','切换断点 · '+point,e=>togglePoint(point,e.shiftKey),'','square '+state,14)
        button.setAttribute('aria-pressed',state!=='off')
        const open=btn(null,'转到 '+path+':'+line,()=>act.goto(path,line,column),point,'probe-open fill')
        open.append(span(base(path)+':'+line,'small muted truncate'))
        row.append(button,open)
        list.append(row)
    }
    if(!list.childElementCount)list.append(span('在 Bid 中插入 watch 模板以添加检查点。','small muted'))
}
function persist(){
    setting('debug',options)
    redraw()
}
function togglePoint(point,watch=false){
    const mode=watch?'watch':'break'
    options.mode=selectedMode(point)===mode?'off':mode
    if(options.rule.split(':')[0]!==point)options.rule=point
    persist()
    const label={off:'已取消',watch:'观察',break:'断点'}[options.mode]
    toast(label+' · '+options.rule+(S.playing?' · 下次运行生效':''))
}
function debugPane(body) {
    const pane=el('div','stack scroller')
    pane.id='debug-pane'
    sourcePane(pane)
    const save=persist
    const select=el('select')
    const rule=input('step:tick==60',options.rule)
    for(const [key,name] of [['off','关闭脚本检查点'],['watch','观察'],['break','命中时暂停']])
        select.append(new Option(name,key,false,options.mode===key))
    select.onchange=()=>{options.mode=select.value;rule.disabled=select.value==='off';save()}
    rule.disabled=options.mode==='off'
    rule.oninput=()=>{options.rule=rule.value.trim();save()}
    const check=(key,text)=>{
        const label=el('label','row check')
        const box=input(text,'','checkbox')
        box.checked=options[key];box.onchange=()=>{options[key]=box.checked;save()}
        label.append(box,span(text));return label
    }
    const help=el('small','','请输入名称或条件，如 step:tick==60')
    help.id='invalid-rule'
    const list=el('div','stack')
    list.id='probe-list'
    pane.append(el('h3','','试玩选项'),check('demo','使用演示输入'),check('stats','启动时显示帧调试'),
        el('h3','','脚本检查点'),select,rule,help,el('small','','每次运行激活一条规则。示例  step:tick==60  或  step:jump==true'),
        btn('Play','运行 · F5',()=>act.run(),'应用并运行','primary action'),
        btn('BookOpen','阅读检查点指南',()=>act.open('$sdk/guides/script-debug.md'),'脚本调试指南','solid action'),
        el('h3','','检查点 · F9'),list,el('h3','','运行快照'))
    const sample=el('div','sample stack')
    sample.id='debug-sample'
    sampleInfo(sample);pane.append(sample);body.append(pane);redraw()
}
export function debugSetup() {
    options={mode:'off',rule:'step:tick==60',demo:false,stats:false,...setting('debug')}
    S.debug=options
    startStatements()
    Object.assign(act,{debugPane,playerInspector,togglePoint,pointAtCursor:toggleAtCursor,validRule})
    watchSession()
    const refresh=debounce(()=>{if($('probe-list'))redraw()},220)
    on('index',refresh);on('change',refresh)
    on('stats',stats)
}
