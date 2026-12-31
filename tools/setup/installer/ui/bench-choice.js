import {$} from './text.js'
import {tr} from './device-report.js'
import {pacing,rankSeries} from './bench-rank.js'

const root=$('benchBudget'),target=$('benchGoal'),best=$('benchBest'),stage=$('benchStage')
const note=$('benchGuide'),details=$('benchPace')
const ms=row=>(row.p95/1000).toFixed(2)+' ms'

/** Loading a plan into the device dialog is separate from applying it.
 * A new check must succeed before the user can enable the settings.
 */
export function showBudget(report,focus,label,choose,open){
    root.hidden=true
    target.onchange=best.onclick=stage.onclick=null
    if(!report?.native||!['done','partial','stopped'].includes(report.phase))return
    function paint(){
        const fps=Number(target.value)
        const ranked=rankSeries(report,fps)
        const row=ranked.find(p=>p.index===focus)
        if(!row){root.hidden=true;return}
        const first=ranked[0],native=pacing(report.native,fps)
        root.hidden=false
        $('benchGoalText').textContent=tr('目标渲染帧率','Target render rate')
        const test=first.simulation
        const state=first.pass?tr('达到目标','On target'):tr('无档位达标','No match')
        const info=test?tr('模拟数据','Test data'):state
        best.textContent=info+' · '+label(first.plan)
        best.disabled=focus===first.index
        best.onclick=()=>choose(first.index)
        stage.textContent=tr('载入设备检查','Load for device check')
        stage.hidden=!open
        stage.onclick=()=>open?.(row.plan)
        details.textContent=tr('所选 ','Selected ')+label(row.plan)+' · P95 '+ms(row)+' · '+
            row.misses+'/'+row.total+tr(' 帧超时',' over budget')+' · '+tr('原生 ','Native ')+'P95 '+ms(native)
        const rule=first.pass?
            tr('平均和 P95 均达标时优先保留输入分辨率。','For on-target mean and P95, prefer higher input width.'):
            tr('显示超时帧最少的档位。','Showing the fewest missed frames.')
        note.textContent=test?tr('这是模拟测试，不能预测显卡上的表现。','Test data cannot predict hardware performance.'):
            rule+tr('只统计实渲帧。',' Only real frames count.')
    }
    target.onchange=paint
    paint()
}
