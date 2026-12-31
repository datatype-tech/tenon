import {tr} from './project-language.js'
import {btn,span} from './core.js'
import {frameImport} from './frame-import.js'
import {reportPanel} from './report-panel.js'

const get=id=>document.getElementById(id)
current.showFrames=frameImport

/** Initialize the dialogs once, then translate only the visible report controls. */
function refresh(){
    get('caption').textContent=tr('本地工具','Local tools')
    get('title').textContent=tr('帧时间、画面与设备检查','Frame times, images and device checks')
    document.title='Tenon · '+get('title').textContent
    get('subtitle').textContent=tr('对照游戏库报告，查找慢帧，逐帧检查渲染差异。','Compare runs, find slow frames and inspect rendered images.')
    get('privacy').textContent=tr('离线分析 · 关闭页面后不保留报告','Offline analysis · Reports are discarded on close')
    get('example').textContent=tr('示例','Examples')
    get('device').textContent=tr('设备检查','Device checks')
    get('timings').textContent=tr('帧预算','Frame budget')

    const view=reportPanel(files=>current.files=files)
    const archives=btn('Film',tr('打开一份或两份帧序列 ZIP','Open one or two frame archives'),()=>frameImport(),
        tr('帧序列 ZIP','Frame ZIPs'),'solid compare-frames',14)
    view.body.querySelector('.evidence-open').after(archives)
    view.body.querySelector('.evidence-intro').append(span(
        tr('也可拖入帧序列 ZIP，对照原生和重建画面。','Drop frame ZIPs to compare native and reconstructed images.'),'zip-info'))
    get('reader').replaceChildren(view.body)
    current.close=()=>{
        current.budget=!!view.body.querySelector('.budget-sheet')
        current.target=view.body.querySelector('.budget-target')?.value
        view.close()
    }

    /** The optional built-in samples follow the exact same path as files selected by the user. */
    function example(key){
        const files=examples[key].map(([name,source])=>new File([source],name,{type:'application/json'}))
        return view.open(files,key==='timings')
    }
    for(const key of ['device','timings']){
        const button=get(key)
        button.hidden=examples[key].length===0
        if(button.hidden)continue
        button.onclick=()=>example(key)
        button.parentElement.hidden=false
    }
    if(current.files.length){
        view.open(current.files,current.budget).then(()=>{
            const field=view.body.querySelector('.budget-target')
            if(!field||!current.target)return
            field.value=current.target
            field.dispatchEvent(new Event('change'))
        })
    }else{
        const key=location.hash.slice(1)
        if(['device','timings'].includes(key)&&examples[key].length)example(key)
    }
    document.ondragover=event=>event.preventDefault()
    document.ondrop=view.body.ondrop=event=>{
        event.preventDefault()
        event.stopPropagation()
        view.body.classList.remove('dragging')
        if(get('modal').open)return
        const files=[...event.dataTransfer.files]
        if(files.some(file=>/\.zip$/i.test(file.name)))frameImport(files)
        else view.open(files)
    }
}
current.refresh=refresh
refresh()
