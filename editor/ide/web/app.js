import {tr,$,state as S,act,hydrate,guard,fail,el,span,icon,btn,api,demo,setting,on,phone,log,toast,base} from './core.js'
import {shellLanguage} from './shell-language.js'
import {resumeLibrary} from './language-menu.js'
import {startProject,resumeProject} from './project.js'
import {operations} from './operations.js'
import {tabs} from './tabs.js'
import {layout} from './layout.js'
import {explorer} from './explorer.js'
import {commands} from './commands.js'
import {diagnostics} from './diagnostics.js'
import {dockSetup} from './dock.js'
import {search,searchPane} from './search.js'
import {author} from './author.js'
import {scene} from './scene.js'
import {sceneMenu,entityMenu,hierarchy} from './entities.js'
import {inspector} from './inspector.js'
import {play} from './play.js'
import {savingSetup} from './saving.js'
import {codeView} from './editor.js'
import {startCompletion} from './vendor.js'
import {standalone} from './preferences.js'
import {routes} from './route-bake.js'
import {mobile} from './mobile.js'

function metrics() {
    const bar=$('metrics'),t=S.tab,model=S.scene?.model
    bar.replaceChildren()
    if(t?.kind==='scene'&&model&&t.mode!=='source'&&S.scene.path===t.path){
        const info=span('','row')
        info.append(icon('Box',13),span(model.triangles.toLocaleString()+tr(' 三角形',' triangles')))
        bar.append(info,span(model.width+' × '+model.height),span(S.scene.snapshot?tr('光追快照','Ray-traced snapshot'):model.backend.toUpperCase()+tr(' 光追',' RT')))
    }else if(t?.kind==='player'&&S.stats){
        const s=S.stats
        bar.append(span(s.renderer||''),span(s.width+' × '+s.height),span(s.paused?tr('已暂停','Paused'):tr('帧 ','Frame ')+(s.frames||0)))
    }else if(t?.cm){
        bar.append(span(t.cm.doc.lines+tr(' 行',' lines')),span(tr('缩进 ','Indent ')+S.settings.tabSize))
    }
}
async function main(){
    shellLanguage()
    hydrate()
    if(demo){
        const sample=await import('./sample.js')
        await sample.install()
        document.body.classList.add('demo')
        $('run').title=tr('当前资源与预编译脚本 · F5','Play with current assets and precompiled scripts · F5')
        $('export').title=tr('下载当前工程 ZIP 或打开项目库','Download the project ZIP or open the project library')
    }
    const project=await api('tree')
    document.title=project.title+' · Tenon Editor'
    await startProject(project)
    Object.assign(act,{metrics,search,searchPane,sceneMenu,entityMenu,hierarchy,standalone,
        complete:()=>codeView()&&startCompletion(codeView())})
    for(const part of [layout,operations,tabs,savingSetup,diagnostics,explorer,inspector,scene,author,dockSetup,play,commands,mobile,routes])part()
    on('active',metrics);on('change',metrics)
    if(!demo)(await import('./shared.js')).start()
    await resumeProject()
    if(demo)$('message').textContent=tr('试玩使用当前资源与预编译脚本','Play uses current assets with precompiled scripts')
    document.body.dataset.ready='true'
    await resumeLibrary()
}
main().catch(e=>{
    fail(e)
    const box=$('welcome')
    box.replaceChildren(icon('CircleAlert',32),el('h2','',tr('工程未能打开','Unable to open project')),span(e.message),btn('RefreshCw',tr('重新载入','Reload'),()=>location.reload(),tr('重新载入','Reload'),'solid'))
    console.error(e)
})
