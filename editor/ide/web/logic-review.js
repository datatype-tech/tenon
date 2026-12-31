import {tr,el,btn,span} from './core.js'
import {previewButton} from './logic-screen.js'
import {operations} from './logic-data.js'

const text=value=>value===undefined?'—':value===''?tr('原材质','Original'):String(value)
const label=row=>{
    if(row.kind==='resume')return tr('恢复','Resume')
    if(row.kind==='result')return tr('写入返回值','Write result')
    return operations[row.kind]||row.kind
}

function describe(row){
    const value=text(row.value)
    if(row.dest)return row.key+'  '+text(row.before)+' → '+value
    if(row.kind==='branch'||row.kind==='if')return (row.value?tr('真','True'):tr('假','False'))+' → '+(row.next||tr('结束','End'))
    if(row.kind==='wait')return tr('等待至帧 ','Wait for frame ')+value
    if(row.kind==='resume')return tr('恢复到 ','Resume at ')+(row.next||tr('结束','End'))
    if(row.kind==='call')return row.key+'('+[...row.args.values()].join(', ')+')'
    return (row.key?row.key+' = ':'')+value
}

/** Navigate an immutable prefix of the latest batch. Selecting an operation switches the
 * visible graph but leaves the player's breakpoints and the simulation clock alone.
 */
export function reviewPanel(v,board,paint){
    const root=el('section','logic-review stack')
    const controls=el('div','row'),line=el('div','row')
    const count=span('','mono small'),summary=span('','fill mono truncate')
    const scrub=el('input','fill')
    const clipped=span('','small')
    let history,index=-1
    const toggle=btn('History',tr('回看执行步骤','Review execution'),toggleReview,tr('回看','Review'),'solid',14)
    const close=btn('X',tr('关闭回看','Close review'),toggleReview,'','tiny',14)
    const jump=btn('Target',tr('查找所选节点的下一次执行','Find next visit to selected node'),()=>{
        seek(history.find(v.selected,index))
    },tr('下次命中','Next visit'),'solid',14)
    const names=[
        ['previous','ArrowLeft',tr('上一步','Previous operation')],
        ['next','ArrowRight',tr('进入下一步','Step into')],
        ['over','SkipForward',tr('步过调用','Step over')],
        ['out','ArrowUp',tr('跳出函数','Step out')]
    ]
    const steps=names.map(([mode,icon,title])=>{
        const button=btn(icon,title,()=>seek(history.advance(index,mode)),'','tiny',15)
        button.dataset.move=mode
        return button
    })
    root.setAttribute('aria-label',tr('模拟步骤回看','Simulation review'))
    summary.setAttribute('aria-live','polite')
    scrub.type='range';scrub.min='1';scrub.step='1'
    scrub.setAttribute('aria-label',tr('执行步骤','Execution step'))
    scrub.oninput=()=>seek(scrub.valueAsNumber-1)
    controls.append(...steps,el('i','sep'),count,scrub,close)
    line.append(summary,clipped,jump)
    root.append(controls,line)

    function sync(){
        if(!v.review)return
        const found=history.find(v.selected,index)
        jump.disabled=found<0||found===index
    }
    function seek(position){
        const view=history?.inspect(position)
        if(!view)return
        index=position
        v.review=view
        const {row}=view
        count.textContent=(index+1)+' / '+history.rows.length
        scrub.value=String(index+1)
        const title=tr('帧 ','Frame ')+row.base.tick+' · '+row.id+' · '+label(row)+' · '+describe(row)
        summary.title=summary.textContent=title
        scrub.setAttribute('aria-valuetext',title)
        for(const button of steps)button.disabled=history.advance(index,button.dataset.move)<0
        v.select(row.id)
        board.reveal(row.id,true)
    }
    function toggleReview(){
        if(!history?.rows.length)return
        if(v.review){show(false);paint()}
        else{
            show(true)
            const selected=history.find(v.selected)
            seek(selected<0?0:selected)
        }
    }
    function show(open){
        root.hidden=!open
        toggle.setAttribute('aria-pressed',String(open))
        if(!open)v.review=null
    }
    function replace(batch){
        history=batch
        index=-1
        toggle.disabled=!history?.rows.length
        show(!toggle.disabled&&!!v.review)
        if(toggle.disabled)return
        const missing=history.total-history.rows.length
        clipped.textContent=missing?tr('另有 ','Omitted ')+missing+tr(' 步未记录',' steps'):''
        clipped.hidden=!missing
        scrub.max=String(history.rows.length)
        if(v.review)seek(0)
    }
    replace(null)
    v.seek=seek
    return {root,toggle,sync,replace}
}

/** Expose the selected operation's caller chain and reconstructed post-operation state. */
export function reviewFields(root,v,group){
    const {row,stack,registers,outputs,command}=v.review
    const current=group(root,'History',tr('执行回看','Execution review'),tr('帧 ','Frame ')+row.base.tick)
    current.classList.add('logic-record')
    previewButton(current,v)
    current.append(span(row.id+' · '+label(row),'bright'),span(describe(row),'mono'))
    if(row.next)current.append(span('→ '+row.next,'small muted'))
    function entries(title,values){
        if(!values.size)return
        current.append(span(title,'small muted'))
        for(const [key,value] of values){
            const line=el('div','row')
            line.append(span(key,'fill mono truncate'),span(text(value),'mono bright'))
            current.append(line)
        }
    }
    if(row.args)entries(tr('调用参数','Arguments'),row.args)
    for(const {scope,local} of stack){
        const visit=btn('ArrowUp',tr('跳到调用处','Go to call')+' · '+scope.caller,()=>v.seek(scope.start),
            scope.caller+' → '+scope.fn,'solid',13)
        current.append(visit)
        entries(tr('局部变量','Locals'),local)
    }
    entries(tr('主图变量','Global variables'),registers)
    entries(tr('实体','Entities'),outputs)
    entries(tr('指令','Commands'),command)
}
