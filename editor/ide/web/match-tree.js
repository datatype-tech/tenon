import {tr,state as S,act,icon,span,base,btn} from './core.js'
import {label} from './match-data.js'

export const matchTab=()=>S.tab?.kind==='match'&&S.tab.mode!=='source'?S.tab:null
export function matchHeader(body,add){
    const tab=matchTab()
    body.append(btn('Activity',tr('匹配参数','Match settings'),()=>act.inspect('auto',true),base(tab.path),'level-title',16))
    add('Plus',tr('添加动作片段','Add clip'),()=>tab.match?.add())
}

export function matchTree(list,filter,treeRow){
    const v=matchTab()?.match
    if(!v?.data)return
    const {clips,bones,root}=v.data
    const section=(key,name,glyph,count)=>{
        const row=treeRow(name,0,true,!v.folded.has(key),icon(glyph,15),false,key)
        row.append(span(count+'','small muted'))
        row.onclick=()=>{
            if(v.folded.has(key))v.folded.delete(key)
            else v.folded.add(key)
            act.refreshTree()
        }
        list.append(row)
        return !v.folded.has(key)||filter
    }
    if(section('clips',tr('动画片段','Animation clips'),'Layers',clips.length)){
        for(const [i,c] of clips.entries()){
            const name=label(c)
            if(filter&&!(name+' '+c.clip).toLowerCase().includes(filter))continue
            const playing=v.valid&&v.pose?.active===i
            const row=treeRow(name,1,false,false,icon(playing?'Play':'Activity',14),i===v.selected,'clip'+i)
            const detail=c.velocity||c.turn!=null?Number(Math.hypot(...(c.velocity||[0,0])).toFixed(2))+' m/s':tr('根运动','Root motion')
            row.append(span(detail,'small muted mono'))
            row.dataset.matchClip=i
            row.classList.toggle('match-winning',playing)
            row.onclick=()=>v.select(i)
            list.append(row)
        }
    }
    if(section('joints',tr('姿势通道','Pose channels'),'GitFork',bones.length)){
        for(const [i,name] of [root,...bones].entries()){
            if(filter&&!name.toLowerCase().includes(filter))continue
            const id=v.pose?.nodes?.findIndex(n=>n.name===name)??-1
            const row=treeRow(name,1,false,false,icon(i?'CircleDot':'Crosshair',14),
                id>=0&&id===v.bone,'channel'+i)
            if(i===0)row.append(span(tr('根','Root'),'small muted'))
            row.onclick=()=>v.pick(id)
            list.append(row)
        }
    }
}
