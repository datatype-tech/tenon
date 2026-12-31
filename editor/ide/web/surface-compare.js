import {tr,btn,el,span,api} from './core.js'
import {instanceMode} from './surface-params.js'

/** Render the linked material at the same camera, light and quality as its instance.
 * Moving the wipe only clips the existing images. Keep at most one source render.
 */
export function compareMaterial(v,host,area,schedule,labels={}){
    const row=el('div','mat-wipe row')
    const layer=el('div','mat-reference')
    const image=el('img')
    image.alt=labels.source||tr('源材质预览','Source preview')
    const bar=el('i','mat-divider')
    const before=span(labels.source||tr('源材质','Source'))
    const after=span(labels.result||tr('实例','Instance'))
    const slider=el('input','fill')
    slider.type='range';slider.min='0';slider.max='100';slider.value='50'
    slider.setAttribute('aria-label',tr('源材质显示比例','Source visibility'))
    const label=labels.compare||tr('对比源材质','Compare source')
    const button=btn('Columns2',label,()=>{
        enabled=!enabled
        sync()
        schedule(true)
    },label,'solid',15)
    row.append(button,slider)
    layer.append(image,bar,before,after)
    area.insertBefore(layer,area.children[1])
    host.append(row)
    let enabled=!!labels.enabled,key='',href=''
    const available=()=>labels.enabled||instanceMode(v?.mode)
    const active=()=>available()&&enabled
    function position(){
        const value=slider.valueAsNumber
        layer.style.setProperty('--fraction',value+'%')
        slider.setAttribute('aria-valuetext',value+'% '+before.textContent)
        before.hidden=value<22
        after.hidden=value>78
        bar.classList.toggle('edge',value===0||value===100)
    }
    slider.oninput=position
    function move(event){
        const bounds=area.getBoundingClientRect()
        if(bounds.width)slider.value=String(100*(event.clientX-bounds.left)/bounds.width)
        position()
    }
    bar.onpointerdown=e=>{
        if(e.button!==0)return
        e.stopPropagation()
        e.preventDefault()
        bar.setPointerCapture(e.pointerId)
        move(e)
    }
    bar.onpointermove=e=>{if(bar.hasPointerCapture(e.pointerId))move(e)}
    bar.ondblclick=e=>{e.stopPropagation();slider.value='50';position()}
    position()
    function sync(){
        row.hidden=!available()
        slider.disabled=!enabled
        button.setAttribute('aria-pressed',String(enabled))
        if(row.hidden||!enabled)layer.hidden=true
        return !row.hidden
    }
    function clear(){
        if(href.startsWith('blob:'))URL.revokeObjectURL(href)
        key=href=''
    }
    /** A borrowed URL stays valid until the next source render or disposal. */
    const cached=job=>key===JSON.stringify(job)?href:''
    async function show(job,signal,current){
        const next=JSON.stringify(job)
        if(key!==next){
            const result=await api('scene',job,signal)
            if(!current())return
            clear()
            href=result.blob?URL.createObjectURL(result.blob):'data:image/png;base64,'+result.image
            image.src=href
            await image.decode()
            if(!current())return
            key=next
        }
        layer.hidden=false
    }
    layer.hidden=row.hidden=true
    return {active,show,sync,clear,cached,hide:()=>{layer.hidden=true}}
}
