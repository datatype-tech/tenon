import {tr,el,span,btn,icon} from './core.js'
import {encounter} from './ability-sim.js'

const reasons={cancel:tr('已中断','Cancelled'),block:tr('被标签阻止','Blocked'),require:tr('缺少标签','Missing tag'),
    cost:tr('资源不足','Insufficient resource'),cooldown:tr('冷却','Cooldown'),stacks:tr('已满层','At cap')}
const phases={impact:tr('命中','Hit'),resist:tr('抵挡','Resist'),instant:tr('即时','Instant'),refresh:tr('续期','Refresh'),start:tr('生效','Start'),expire:tr('到期','Expire'),
    pulse:tr('周期','Pulse'),commit:tr('释放','Commit'),cancel:reasons.cancel,windup:tr('蓄力','Windup')}
const ticks=n=>n+tr(' 帧',' ticks')

/** Local fixed-step controls. Click requests bypass the button binding but respect all gates. */
export function preview(pane,v){
    const frame=span('','ab-frame mono'),title=el('div','ab-header row')
    const bar=el('div','ab-play row'),select=el('select'),notice=span('','small')
    const stats=el('div','ab-stats'),effects=el('div','ab-active stack')
    const tags=el('div','ab-chips'),events=el('div','ab-log'),timer=el('div','ab-timer')
    let sim,log,tagButtons,info,pair
    const who=el('select','ab-role')
    who.setAttribute('aria-label',tr('查看模拟角色','Inspect simulated actor'))
    who.append(new Option(tr('自身','Self'),'self'),new Option(tr('目标','Target'),'target'))
    who.onchange=()=>gauges()
    const inspected=()=>who.value==='target'?pair.target:pair.source
    const ability=()=>v.data.abilities[select.selectedIndex]
    const cancel=btn('X',tr('中断蓄力','Cancel windup'),()=>advance(1,{cancel:select.value}))
    const cast=btn('Play',tr('请求施放技能','Request ability'),()=>advance(1,{request:select.value}),tr('施放','Cast'),'primary',14)
    const hold=btn('Gamepad2',tr('按住绑定输入 60 帧','Hold bound button for 60 ticks'),
        ()=>advance(60,{buttons:[ability().button]}),tr('按住','Hold'),'solid',14)
    select.setAttribute('aria-label',tr('模拟技能','Ability to test'))
    select.onchange=()=>paint()
    notice.setAttribute('role','status')
    title.append(icon('Activity'),span(tr('技能模拟','Ability simulation'),'fill bright'),who,frame,
        btn('RotateCcw',tr('重置技能模拟','Reset simulation'),reset))
    bar.append(select,cast,cancel,hold,el('i','fill'),btn('StepForward',tr('前进一帧','Step one tick'),()=>advance(1),'+1','solid',14))
    for(const n of [30,60])bar.append(btn(null,tr('前进 ','Advance ')+ticks(n),()=>advance(n),'+'+n,'solid'))
    function section(label){
        const h=el('h3','row ab-subheading',label)
        pane.append(h)
        return h
    }
    function fill(root,n){
        const track=el('div','ab-track'),portion=el('i')
        portion.style.width=Math.min(100,Math.max(0,100*n))+'%'
        track.append(portion)
        root.append(track)
    }
    function reset(){
        const was=select.value
        select.replaceChildren(...v.data.abilities.map(a=>new Option(a.id,a.id)))
        if(v.data.abilities.some(a=>a.id===was))select.value=was
        pair=encounter(v.data)
        sim=v.sim=pair.source
        v.target=pair.target
        who.hidden=!v.data.abilities.some(a=>a.impacts?.length)
        who.value='self'
        log=[]
        tagButtons=new Map()
        pane.replaceChildren(title,bar,timer)
        const indicators=el('div','ab-info row')
        info=span('','fill muted small truncate')
        indicators.append(notice,info)
        pane.append(indicators)
        section(tr('属性','Attributes'))
        pane.append(stats)
        if(v.data.tags?.length){
            section(tr('外部标签','External tags')).append(span(tr('点按切换','Click to toggle'),'muted small'))
            tags.replaceChildren()
            for(const key of v.data.tags){
                const b=btn(null,key,()=>{
                    const role=inspected()
                    role.flag(key,!role.flags.has(key))
                    paint()
                },key,'ab-chip')
                b.dataset.tag=key
                tagButtons.set(key,b)
                tags.append(b)
            }
            pane.append(tags)
        }
        section(tr('生效中','Active effects'))
        pane.append(effects)
        section(tr('事件','Events')).append(span(tr('最近 24 条','Latest 24'),'muted small'))
        pane.append(events)
        paint()
    }
    function advance(steps,input={}){
        for(let n=0;n<steps;n++){
            const {events,tick}=pair.step(input)
            for(const e of events)log.push({...e,tick})
            if(log.length>24)log.splice(0,log.length-24)
        }
        paint()
        events.scrollTop=0
    }
    function gauges(){
        const sim=inspected()
        stats.replaceChildren()
        for(const [key,s] of sim.stats){
            const value=sim.read('attribute',key),box=el('div','ab-stat')
            box.dataset.attribute=key
            const row=el('div','row')
            row.append(span(key,'fill truncate'),span(value,'bright mono'),span('/ '+s.max,'muted mono small'))
            box.title=key+' · '+tr('基础值 ','Base ')+s.base+' · '+tr('加成 ','Modifier ')+s.bonus
            box.append(row)
            fill(box,(value-s.min)/(s.max-s.min))
            stats.append(box)
        }
        for(const [key,b] of tagButtons){
            b.setAttribute('aria-pressed',sim.flags.has(key))
            b.classList.toggle('granted',!!sim.read('tag',key))
            b.title=key+(sim.read('tag',key)?tr(' · 已激活',' · Active'):'')
        }
        effects.replaceChildren()
        if(!sim.active.size)effects.append(span(tr('暂无持续效果','No ongoing effects'),'muted small'))
        for(const [id,e] of sim.active){
            const def=v.data.effects.find(k=>k.id===id),row=el('div','ab-effect row')
            row.append(icon('Sparkles',14),span(id,'truncate'),span('×'+e.stacks,'mono bright'),el('i','fill'),span(ticks(e.remaining),'mono small'))
            fill(row,e.remaining/def.duration)
            effects.append(row)
        }
    }
    function paint(){
        const a=ability(),s=sim.timers.get(a.id)
        frame.textContent='#'+String(sim.tick).padStart(5,'0')
        hold.disabled=!a.button
        cancel.disabled=!s.casting
        const reason=sim.reason(a)
        const ready=tr('就绪','Ready')
        notice.textContent=s.casting?phases.windup+' · '+ticks(s.casting):s.cooldown?reasons.cooldown+' · '+ticks(s.cooldown):
            s.fired?phases.commit:reasons[reason]??ready
        notice.className='small '+(s.casting?'accent':reason?'warning':'ok')
        timer.replaceChildren()
        fill(timer,s.casting?1-s.casting/a.windup:s.cooldown?1-s.cooldown/a.cooldown:reason?0:1)
        info.textContent=[a.button,a.cost?a.resource+' −'+a.cost:null,a.cooldown?reasons.cooldown+' '+ticks(a.cooldown):null].filter(Boolean).join('  ·  ')
        info.title=info.textContent
        gauges()
        const scroll=events.scrollTop
        events.replaceChildren()
        if(!log.length)events.append(span(tr('施放技能后，在这里查看生效顺序','Cast an ability to inspect the event order'),'muted small'))
        for(const e of [...log].reverse()){
            const row=el('div','ab-event')
            row.dataset.phase=e.phase
            const name=(e.target?'→ ':'')+e.id
            row.append(span('#'+e.tick,'mono muted'),span(phases[e.phase],'sub'),span(name,'truncate bright'),
                span(e.reason?reasons[e.reason]:e.cue,'truncate accent'),span(e.amount,'mono'))
            row.title=e.id+' · '+e.cue
            events.append(row)
        }
        events.scrollTop=scroll
    }
    function focus(){
        if(v.section==='abilities')select.selectedIndex=v.index
        paint()
    }
    return {reset,focus}
}
