import {tr,act,state as S,guard,el,span,btn,tabFor,toast,on,file,source} from './core.js'
import {path} from './logic-data.js'

import {path as treePath,status} from './behavior-data.js'
import {path as abilityPath} from './ability-data.js'

/** Each visual asset keeps its own source version and latest live snapshot. */
function probes(path,kind,prefix,title){
    const matches=record=>record?.file===path&&typeof record.values?.node==='string'
    const target=id=>prefix+'.'+id
    const nodeMode=id=>S.debug?.rule?.split(':')[0]===target(id)?S.debug.mode:'off'
    let last,version,frame

    /** Keep simulation and real player snapshots independent. A changed source invalidates highlights. */
    function sample(v){
        return S.playing&&last&&v.source===version?last:null
    }

    async function locateNode(record){
        if(!matches(record)||!file(path))return
        last=record
        const tab=await act.open(path,'visual')
        if(tab!==S.tab)return
        requestAnimationFrame(()=>{
            const v=tab[kind]
            if(!v?.data||S.tab!==tab)return
            if(v.source!==version)return toast(tr('当前','Current')+title+tr('与本次运行版本不同，请重新运行','Source differs from this session. Run again.'))
            if(kind==='abilities'){
                const index=v.data.abilities.findIndex(n=>n.id===record.values.node)
                if(index>=0)v.select('abilities',index,true)
            }else if(v.data.nodes.some(n=>n.id===record.values.node))v.select(record.values.node,true)
        })
    }

    function watchLogic(){
        on('connected',()=>{version=source(path);last=null})
        on('stopped',()=>{last=version=null})
        on('sample',record=>{
            if(!matches(record))return
            last=record
            if(record.break)return guard(()=>locateNode(record))()
            if(!frame)frame=requestAnimationFrame(()=>{
                frame=null
                const v=tabFor(path)?.[kind]
                if(v?.data&&S.tab===v.tab)v.displaySample()
            })
        })
        on('checkpoint',()=>{
            const v=tabFor(path)?.[kind]
            if(v?.data&&S.tab===v.tab)v.displaySample(true)
        })
    }

    function probeFields(root,v,n,group){
        const point=target(n.id)
        const controls=group(root,'CircleDot',tr('试玩调试','Play debugger'))
        const buttons=el('div','row')
        for(const [mode,icon,label] of [['break','CircleDot',tr('断点','Breakpoint')],['watch','Eye',tr('观察','Watch')]]){
            const item=btn(icon,label+' · '+n.id,()=>act.togglePoint(point,mode==='watch'),label,'solid',13)
            item.setAttribute('aria-pressed',nodeMode(n.id)===mode)
            buttons.append(item)
        }
        const run=btn('Play',tr('运行至节点 · ','Run to node · ')+n.id,async()=>{
            if(nodeMode(n.id)!=='break')act.togglePoint(point)
            await act.run()
        },tr('运行到此','Run here'),'primary',13)
        run.disabled=S.job?.state==='working'
        buttons.append(run)
        controls.append(buttons)
        const result=el('div','logic-observation stack')
        controls.append(result)
        v.renderObservation=()=>{
            result.replaceChildren()
            if(S.playing&&last&&v.source!==version)
                return result.append(span(title+tr('已改变，请重新运行。',' changed. Run again.'),'small muted'))
            const record=sample(v)
            if(!record||record.values.node!==n.id)return
            result.append(span(tr('试玩 · 第 ','Play · Frame ')+record.tick+tr(' 帧 · 命中 ',' · Hits ')+(record.values.hits??1)+tr(' 次',' times'),'small bright'))
            const labels=kind==='abilities'
                ?{fired:tr('已施放','Fired'),cooldown:tr('冷却','Cooldown'),casting:tr('蓄力','Windup'),reason:tr('未施放原因','Rejection'),
                    cue:tr('提示','Cue'),base:tr('基础资源','Base resource'),cost:tr('消耗量','Cost')}
                :kind==='behavior'
                ?{status:tr('节点状态','Node state'),next:tr('父节点','Parent node'),task:tr('任务','Task'),token:tr('请求编号','Request ID'),cancelled:tr('中断编号','Interrupt ID'),remaining:tr('其余变量数','Other variables')}
                :{value:tr('节点值','Node value'),next:n.op==='math'?tr('使用节点','Consumer'):tr('执行去向','Next node'),remaining:tr('其余变量数','Other variables')}
            for(const [key,value] of Object.entries(record.values)){
                const stacks=kind==='abilities'&&key.startsWith('stacks.')
                if(!Object.hasOwn(labels,key)&&!key.startsWith('var.')&&!stacks)continue
                const row=el('div','row')
                const label=labels[key]??(stacks?key.slice(7)+' ×':key.slice(4))
                const shown=key==='status'?status[value]:value===''?(kind==='logic'?tr('结束','End'):tr('无','None')):String(value)
                row.append(span(label,'fill truncate muted'),span(shown,'mono'))
                result.append(row)
            }
        }
        v.renderObservation()
    }
    return {matches,nodeMode,sample,locateNode,watchLogic,probeFields}
}

export const abilityDebug=probes(abilityPath,'abilities','ability',tr('技能系统','Abilities'))
export const behaviorDebug=probes(treePath,'behavior','ai',tr('行为树','Behavior tree'))
export const {nodeMode,sample,locateNode,watchLogic,probeFields}=probes(path,'logic','logic',tr('逻辑图','Logic graph'))
