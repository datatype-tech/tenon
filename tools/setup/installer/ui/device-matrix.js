/** Keep the launcher, result grid and local export on the same closed set of options. */
const keys=['width','height','mode','rays','model','frames','target','refresh','reflex']
export const samePlan=(a,b)=>keys.every(k=>a[k]===b[k])
export const imageModes=['quality','balanced','performance','ultra-performance','dlaa']
const factors=['off','auto','2x','3x','4x','5x','6x']

/** DLAA requires a fixed input. Generated frame counts are device capabilities, never inferred. */
export function plansFor(base,scope){
    const result=[]
    const both=scope==='pair'||scope==='matrix'
    const modes=scope==='matrix'||scope==='modes'?imageModes:[base.mode]
    const generation=both?['off',base.frames==='off'?'auto':base.frames]:[base.frames]
    for(const mode of modes){
        for(const rays of both?[false,true]:[base.rays]){
            for(const frames of scope==='frames'?factors:generation){
                result.push({...base,mode,rays,frames,target:mode==='dlaa'?0:base.target,
                    model:rays===base.rays?base.model:'default',refresh:frames==='auto'?base.refresh:0})
            }
        }
    }
    return result
}

/** Store only the structured process report and the selected game ID. All diagnostics
 * remain local. Neither raw traces, filenames nor environment variables are included.
 */
export function evidence(project,scope,windowed,requested,results){
    const rows=results.map(({plan,report})=>{
        const passed=report.status==='ready'
        const ran=report.window?.rendered>0
        const phase=passed?(ran?'window':'initialization'):'unverified'
        return {plan,report,phase,recorder:!!report.test}
    })
    const complete=rows.length
    const passed=rows.filter(row=>row.report.status==='ready')
    return {format:'tenon.device-check.v1',game:project,scope,windowed,requested,
        completed:complete,interrupted:complete!==requested,passed:passed.length,
        recorderPasses:passed.filter(row=>row.recorder).length,
        windowPasses:passed.filter(row=>row.phase==='window').length,
        rows}
}

export function exportChecks(data){
    const blob=new Blob([JSON.stringify(data,null,2)+'\n'],{type:'application/json'})
    const link=document.createElement('a')
    link.href=URL.createObjectURL(blob)
    link.download='Tenon-'+data.game+'-DLSS-'+data.scope+'.json'
    link.click()
    setTimeout(()=>URL.revokeObjectURL(link.href),30000)
}
