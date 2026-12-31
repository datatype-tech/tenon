import {tr,dir,el,file} from './core.js'
import {hasAudio} from './timeline-format.js'
import {audioIssue} from './timeline-length.js'
import {duration} from './audio-io.js'

/** Track the current draft. Stale metadata callbacks cannot overwrite newer validation. */
export function checkAudio(view){
    const banner=el('button','cut-audio-error truncate')
    banner.type='button'
    banner.id='cut-audio-error'
    banner.hidden=true
    banner.setAttribute('aria-live','polite')
    const cache=new Map()
    let current,check,issue
    banner.onclick=()=>{
        if(issue)view.pick(view.lanes.find(l=>l.kind===issue.kind),issue.index,true)
    }
    function update(){
        current?.abort()
        current=null
        issue=null
        banner.hidden=true
        check=null
        if(!hasAudio(view.data))return
        const folder=dir(view.tab.path)+'/'
        current=new AbortController()
        const {signal}=current
        async function measure(path){
            signal.throwIfAborted()
            const item=file(folder+path)
            if(item?.kind!=='audio')throw Error(tr('找不到音频文件','Audio file missing'))
            const prior=cache.get(item.path)
            if(prior?.item===item&&prior.stamp===item.stamp)return prior.seconds
            const seconds=await duration(item,signal)
            signal.throwIfAborted()
            if(Number.isFinite(seconds)&&seconds>0)cache.set(item.path,{item,stamp:item.stamp,seconds})
            return seconds
        }
        check=audioIssue(view.data,measure).then(result=>{
            if(signal.aborted||!result)return
            issue=result
            banner.hidden=false
            banner.textContent=result.message
            banner.title=result.message+tr(' · 点击定位',' · Click to locate')
        },error=>{
            if(!signal.aborted)throw error
        })
    }
    async function requireValid(){
        const snapshot=check
        await snapshot
        if(snapshot!==check||current?.signal.aborted)throw Error(tr('时间轴已更新，请重试','Timeline changed. Try again.'))
        if(issue)throw Error(issue.message)
    }
    return {banner,update,requireValid,dispose:()=>{current?.abort();cache.clear()}}
}
