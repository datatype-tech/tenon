import {tr,$,act,state as S,el,btn,span,on,log} from './core.js'
import {locateNode,watchLogic,behaviorDebug,abilityDebug} from './logic-debug.js'
import {path as logicPath} from './logic-data.js'
import {locationOf} from './checkpoints.js'
import {redrawProbes} from './editor.js'

let pinned,scheduled
function jump(record) {
    if(abilityDebug.matches(record))return abilityDebug.locateNode(record)
    if(behaviorDebug.matches(record))return behaviorDebug.locateNode(record)
    if(record.file===logicPath)return locateNode(record)
    const where=locationOf(record)
    if(where){
        act.side('debug',false)
        return act.goto(where.path,where.line,where.column)
    }
}
function draw(){
    for(const id of ['debug-sample','live-sample'])if($(id))sampleInfo($(id))
}

export function sampleInfo(box) {
    const records=S.samples||[]
    const record=pinned||records.at(-1)
    box.replaceChildren()
    if(!record){box.append(span(tr('等待命中检查点…','Waiting for a checkpoint…'),'small muted'));return}
    const index=records.indexOf(record)
    const previous=records[index-1]
    const title=record.point+' · #'+record.tick
    const path=record.file&&record.file!=='Game.step'?record.file+':'+record.line:'Game.step'
    const nav=el('div','row sample-nav')
    function move(offset){
        pinned=records[index+offset]
        draw()
    }
    const back=btn('ChevronLeft',tr('上一条快照','Previous snapshot'),()=>move(-1))
    const next=btn('ChevronRight',tr('下一条快照','Next snapshot'),()=>move(1))
    const follow=btn('Radio',tr('跟随最新快照','Follow latest snapshot'),()=>{pinned=null;draw()},pinned?tr('跟随','Follow'):tr('最新','Latest'),'sample-follow',13)
    back.disabled=index<=0
    next.disabled=index<0||index>=records.length-1
    follow.setAttribute('aria-pressed',!pinned)
    nav.append(back,span(index<0?tr('已固定','Pinned'):(index+1)+' / '+records.length,'small fill'),next,follow)
    box.append(nav,btn('CircleDot',title+' · '+path,()=>jump(record),title,'sample-jump',14))
    if(path!=='Game.step')box.append(span(path,'small muted truncate'))
    for(const [k,v] of Object.entries(record.values||{})){
        const row=el('div','row sample-value')
        const code=el('code','',JSON.stringify(v))
        const before=previous?.values?.[k]
        if(previous?.point===record.point&&before!==undefined&&JSON.stringify(before)!==code.textContent){
            row.classList.add('changed')
            row.title=tr('上一条 · ','Previous · ')+JSON.stringify(before)
        }
        row.append(span(k,'truncate'),code)
        box.append(row)
    }
}
export function watchSession(){
    watchLogic()
    behaviorDebug.watchLogic()
    abilityDebug.watchLogic()
    on('connected',()=>{
        pinned=null
        S.probeHit=null
        redrawProbes();draw()
    })
    on('sample',record=>{
        if(!scheduled)scheduled=requestAnimationFrame(()=>{scheduled=null;draw()})
        if(record.break){
            pinned=null
            S.probeHit=locationOf(record)
            redrawProbes()
            log(tr('命中检查点 · ','Checkpoint · ')+record.point+'  #'+record.tick,'info','Debug')
        }
    })
    const clear=()=>{
        if(S.probeHit){S.probeHit=null;redrawProbes()}
    }
    on('stopped',clear)
    on('stats',s=>{if(!s.paused)clear()})
}
