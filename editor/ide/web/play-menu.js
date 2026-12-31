import {tr,$,act,state as S,demo,icon} from './core.js'
import {pickWalk} from './walk.js'
import {openPeers} from './peers-settings.js'
import {peerOptions} from './peers.js'
import {menu} from './dialogs.js'

export function playOptions(){
    menu($('run-options'),[
        ['Play',demo?tr('使用当前资源试玩','Play with current assets'):tr('保存并运行','Save and play'),()=>act.run(),'F5'],
        !demo&&['Network',tr('多人试玩…','Multiplayer…'),openPeers],
        ['Aperture',tr('单独试玩当前关卡','Play this level'),act.playLevel,'Ctrl F5'],
        ['Compass',tr('第一人称试玩关卡','Play in first person'),()=>act.playLevel(true)],
        S.scene?.path===S.tab?.path&&['Crosshair',tr('点选落点后试玩','Click a start point to play'),pickWalk],
        !!S.hold&&['StepForward',tr('单步执行 Bid 语句','Step into Bid statement'),()=>act.resume(true),'F10'],
        !!S.hold&&['CircleDot',tr('运行到当前语句','Run to cursor'),()=>act.runToCursor(),'Ctrl F8'],
        !!S.hold&&['ArrowRight',tr('步过函数调用','Step over call'),()=>act.resume('over'),'Ctrl F10'],
        !!S.hold&&['ArrowLeft',tr('跳出当前调用','Step out'),()=>act.resume('out'),'Shift F10'],
        ['Bug',tr('调试选项','Debug options'),()=>act.side('debug')],['Activity',tr('调试面板','Debug panel'),S.playing?()=>act.send('stats'):null,'F3'],
        ['Download',tr('导出运行轨迹','Export trace'),S.playing?()=>act.send('trace'):null],
        null,['CircleCheck',tr('检查 Bid','Check Bid'),()=>act.diagnose(true)],['Hammer',tr('检查 Web 目标','Check web target'),()=>act.run('check',{platform:'web'})],
        ['ExternalLink',tr('独立窗口试玩','Play in separate window'),S.playing&&!demo&&!peerOptions()?()=>window.open($('game').querySelector('iframe').src,'_blank','noopener'):null]])
}

export function drawPause(){
    const pause=!!(S.hold||S.stats?.paused)
    $('pause').setAttribute('aria-pressed',pause)
    $('pause').replaceChildren(icon(pause?'Play':'Pause',14))
    $('step').title=S.hold?tr('单步执行 Bid 语句 · F10','Step into Bid statement · F10'):tr('前进一步 · F7','Step forward · F7')
}
