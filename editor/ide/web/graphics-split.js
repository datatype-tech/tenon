import {tr,el,icon,clamp} from './core.js'

/** Overlay two equally sized images using a keyboard-accessible divider. */
export function split(box,view){
    const rule=el('div','gfx-rule'),handle=el('i','row')
    handle.append(icon('ChevronLeft',13),icon('ChevronRight',13))
    rule.append(handle)
    const drag=el('input','gfx-divide')
    drag.type='range';drag.min=0;drag.max=100;drag.step=.1
    drag.setAttribute('aria-label',tr('原图与滤镜分界','Before and after divider'))
    function update(value){
        view.tab.divide=clamp(value,0,100)
        drag.value=view.tab.divide
        box.style.setProperty('--divide',drag.value+'%')
    }
    drag.oninput=()=>update(drag.valueAsNumber)
    drag.ondblclick=()=>update(50)
    update(view.tab.divide??50)
    box.append(rule,drag)
    return on=>{
        box.classList.toggle('compare',on)
        drag.disabled=!on
    }
}
