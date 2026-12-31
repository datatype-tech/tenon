import {tr,state as S,el} from './core.js'
import {english} from './project-language.js'
import {debugOptions} from './debug.js'

/** Derive a new URL per player so the viewer always starts with independent settings. */
export function gameAddress(url){
    const target=new URL(url,location.href)
    const debug=debugOptions()
    target.searchParams.set('renderer',S.settings.output)
    target.searchParams.set('editor','1')
    if(english())target.searchParams.set('lang','en')
    if(S.settings.rays!=='project')target.searchParams.set('rays',S.settings.rays)
    if(S.settings.playAA!=='project')target.searchParams.set('aa',S.settings.playAA)
    if(debug.mode!=='off'&&debug.rule)target.searchParams.set(debug.mode,debug.rule)
    if(debug.demo)target.searchParams.set('demo','1')
    if(debug.stats)target.searchParams.set('debug','1')
    return target
}

export function playerFrame(target,number=0){
    const frame=el('iframe')
    frame.title='Tenon · '+S.project.title+(number?' · '+number+tr(' 号',' '):'')
    frame.setAttribute('sandbox','allow-scripts allow-same-origin allow-pointer-lock allow-downloads')
    frame.allow='autoplay; fullscreen; gamepad; cross-origin-isolated'
    frame.src=target.href
    return frame
}
