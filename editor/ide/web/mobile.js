import {$,act,state as S,btn,on,phone,icon,guard} from './core.js'
import {codeView,refreshSettings} from './editor.js'
export function mobile() {
    const bar=$('touchbar')
    const actions=[['Layers','层级',()=>act.side('hierarchy')],['Files','文件',()=>act.side('files')],
        ['Search','搜索',()=>act.side('search')],['FolderOpen','资源',()=>act.dock('assets')],
        ['Terminal','控制台',()=>act.dock('console')],['SlidersHorizontal','检查器',()=>act.toggle('right')],
        ['Ellipsis','更多',()=>act.palette('commands')]]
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
