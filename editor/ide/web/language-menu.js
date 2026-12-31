import {act,state as S,modified,toast,demo} from './core.js'
import {confirm} from './dialogs.js'
import {tr,english} from './project-language.js'

/** Keep document language separate from the language stored in the game's preferences.
 * @param reopen Restore the template chooser after loading the localized editor.
 */
export async function changeLanguage(reopen=false){
    if(S.job?.state==='working'){
        toast(tr('请等待当前任务结束','Wait for the current job to finish.'))
        return false
    }
    if(modified().length){
        const ok=await confirm(tr('切换编辑器语言','Change editor language'),
            tr('切换语言会重新打开工程。先保存全部修改？','Changing language reopens the project. Save all changes first?'),
            tr('保存并切换','Save and switch'),false,tr('取消','Cancel'))
        if(!ok||!await act.save(true))return false
    }
    if(S.playing)await act.stop()
    if(modified().length)return false
    const next=new URL(location.href)
    next.searchParams.set('lang',english()?'zh':'en')
    if(reopen&&demo)next.searchParams.set('library','open')
    location.replace(next)
    return true
}

/** Consume the one-time request so a later refresh returns to the active document. */
export function resumeLibrary(){
    const here=new URL(location.href)
    if(!demo||here.searchParams.get('library')!=='open')return
    here.searchParams.delete('library')
    window.history.replaceState(null,'',here)
    return act.library()
}

export function workspace(){
    const target=new URL(S.project.hub,location.href)
    target.searchParams.set('lang',english()?'en':'zh')
    location.assign(target)
}
