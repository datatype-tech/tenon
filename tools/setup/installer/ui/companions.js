import {$,api,lang} from './text.js'
import {tr} from './device-report.js'

const build=$('adapterBuild'),message=$('adapterLaunch'),reader=$('benchReview')
let enabled={},starting=false

export function libraryTools(tools){
    enabled=tools||{}
    $('adapterTools').hidden=!enabled.builder
    reader.hidden=!enabled.reader
}

export function builderState(pending){
    build.textContent=tr('构建适配器 ↗','Build adapter ↗')
    $('adapterNeeds').textContent=tr('使用自备的 NVIDIA SDK','Use your own NVIDIA SDK')
    build.disabled=pending||starting
}

export function frameReview(report,busy){
    if(!enabled.reader)return
    const current=!busy&&report?.native
    const page=new URL('frame-review.html',location.href)
    page.searchParams.set('lang',lang())
    if(current)page.searchParams.set('report',report.id)
    reader.href=page.href
    reader.textContent=current?tr('分析本次结果 ↗','Analyze run ↗'):tr('打开报告 ↗','Open report ↗')
}

/** A link belongs to one finished capture, even if another window starts recording. */
export function captureReview(report,reference=false){
    const link=$('takeReview')
    link.hidden=!enabled.reader||!report?.native
    if(link.hidden){
        link.removeAttribute('href')
        return
    }
    const page=new URL('frame-review.html',location.href)
    page.searchParams.set('lang',lang())
    page.searchParams.set('capture',report.id)
    if(reference)page.searchParams.set('paired','1')
    link.href=page.href
    link.textContent=tr('分析整段 ↗','Inspect sequence ↗')
}

/** The application chooses and verifies the bundled program. The page never submits a file path. */
build.onclick=async()=>{
    if(!enabled.builder||build.disabled||starting)return
    const popup=window.open('about:blank','_blank')
    if(popup)popup.opener=null
    starting=build.disabled=true
    message.replaceChildren()
    try{
        const {url}=await api('adapter-builder',{language:lang()})
        if(popup&&!popup.closed)popup.location.replace(url)
        else{
            const link=document.createElement('a')
            Object.assign(link,{href:url,target:'_blank',rel:'noopener',textContent:tr('打开构建工具 ↗','Open builder ↗')})
            message.append(link)
        }
    }catch{
        popup?.close()
        message.textContent=tr('工具不可用，请在安装助手内校验文件。','Builder unavailable. Verify files in Setup.')
    }finally{
        starting=false
        build.disabled=$('adapterPick').disabled
    }
}
