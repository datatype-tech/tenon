import {tr,$,act,state as S,btn,on,phone,icon,guard} from './core.js'
import {codeView,refreshSettings} from './editor.js'
export function mobile() {
    const bar=$('touchbar')
    const actions=[['Layers',tr('层级','Tree'),()=>act.side('hierarchy')],['Files',tr('文件','Files'),()=>act.side('files')],
        ['Search',tr('搜索','Search'),()=>act.side('search')],['FolderOpen',tr('资源','Assets'),()=>act.dock('assets')],
        ['Terminal',tr('控制台','Console'),()=>act.dock('console')],['SlidersHorizontal',tr('检查器','Inspect'),()=>act.toggle('right')],
        ['Ellipsis',tr('更多','More'),()=>act.palette('commands')]]
    for(const [name,label,run] of actions)bar.append(btn(name,label,run,label,'touch-action',18))
    const tools=$('mobile-tools')
    for(const label of ['⇥','{','}','(',')','[',']','=','>',';',':','"','/','_','.',',']){
        const key=btn(null,label,()=>{
            const v=codeView()
            if(v){v.dispatch(v.state.replaceSelection(label==='⇥'?' '.repeat(S.settings.tabSize):label));v.focus()}
        },label,'tiny')
        key.onpointerdown=e=>e.preventDefault()
        tools.append(key)
    }
    function update() {
        document.body.classList.toggle('portrait-scene',S.tab?.kind==='scene'&&S.tab.mode==='visual')
        bar.hidden=!phone()
        tools.hidden=!phone()||$('code').hidden||!S.tab?.editable
    }
    matchMedia('(max-width:625px)').addEventListener('change',refreshSettings)
    on('layout',update);on('active',update);update()
}
