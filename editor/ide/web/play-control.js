import {tr,$,state as S,icon} from './core.js'
export const targets={patch:tr('差分更新','Patch'),video:tr('影片导出','Movie export'),preview:tr('试玩','Play'),check:tr('检查工程','Check project'),
    web:'Web',linux:'Linux',windows:'Windows',all:tr('全平台','All platforms'),doctor:tr('环境检查','Environment check'),
    imports:tr('重新导入','Reimport'),'linux-live':tr('Linux 轻量版','Linux lightweight'),'linux-arm64':'Linux ARM64'}
export function drawControl(frame) {
    const working=S.job?.state==='working'
    $('stop').disabled=!S.playing&&!working
    $('pause').disabled=$('step').disabled=!S.playing||!frame
    $('run').disabled=working
    $('run').querySelector('span').textContent=working?tr('构建中','Building'):S.playing?tr('重启','Restart'):tr('运行','Play')
    $('run').classList.toggle('running',!!(working||S.playing))
    $('run').querySelector('svg').replaceWith(icon(working?'LoaderCircle':S.playing?'RotateCw':'Play',14))
    if(working){
        const frames=S.job.total?' '+S.job.current+'/'+S.job.total+tr(' 帧',' frames'):''
        const label=(targets[S.job.target]||S.job.target)+frames+' · '+(S.job.seconds||0).toFixed(1)+' s'
        $('message').textContent=label
        if($('job-time'))$('job-time').textContent=label
    }
}
