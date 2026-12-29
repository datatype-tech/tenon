import {$,act,state as S,demo,icon} from './core.js'
import {menu} from './dialogs.js'

export function playOptions(){
    menu($('run-options'),[
        ['Play',demo?'使用当前资源试玩':'保存并运行',()=>act.run(),'F5'],
        ['Aperture','单独试玩当前关卡',act.playLevel,'Ctrl F5'],
        !!S.hold&&['StepForward','单步执行 Bid 语句',()=>act.resume(true),'F10'],
        ['Bug','调试选项',()=>act.side('debug')],['Activity','调试面板',S.playing?()=>act.send('stats'):null,'F3'],
        ['Download','导出运行轨迹',S.playing?()=>act.send('trace'):null],
        null,['CircleCheck','检查 Bid',()=>act.diagnose(true)],['Hammer','检查 Web 目标',()=>act.run('check',{platform:'web'})],
        ['ExternalLink','独立窗口试玩',S.playing&&!demo?()=>window.open($('game').querySelector('iframe').src,'_blank','noopener'):null]])
}

export function drawPause(){
    const pause=!!(S.hold||S.stats?.paused)
    $('pause').setAttribute('aria-pressed',pause)
    $('pause').replaceChildren(icon(pause?'Play':'Pause',14))
    $('step').title=S.hold?'单步执行 Bid 语句 · F10':'前进一步 · F7'
}
