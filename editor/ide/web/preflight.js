import {tr} from './project-language.js'
import {path as lantern,decodeCourse} from './lantern-data.js'
import {path as abilities,parseAbilities,available,signal} from './ability-data.js'
import {path as behavior,parseBehavior} from './behavior-data.js'
import {path as logic,parseLogic} from './logic-data.js'
import {path as graphics,parseGraphics} from './graphics-data.js'
import {path as hud,parseHud} from './hud-data.js'
import {path as controls,parseControls} from './controls-data.js'

const formats=new Map([[graphics,[tr('画质设置','Graphics'),parseGraphics]],[controls,[tr('操作设置','Controls'),parseControls]],
    [hud,[tr('游戏界面','Game UI'),parseHud]],[logic,[tr('游戏逻辑','Game logic'),parseLogic]],
    [lantern,[tr('港灯路线','Beacon route'),decodeCourse]],
    [abilities,[tr('技能','Abilities'),parseAbilities]],[behavior,[tr('行为树','Behavior tree'),parseBehavior]]])
export const managed=path=>formats.has(path)
const position=(text,offset)=>{
    const before=text.slice(0,Math.max(0,offset))
    return {line:before.split('\n').length,column:before.length-before.lastIndexOf('\n')}
}
const issue=(path,message,text,at=0)=>({source:formats.get(path)[0],path,message,severity:'error',...position(text,at)})

/** Resolve the variable slots declared implicitly by the same operators as the player. */
function variables(graph){
    const slots=new Set()
    for(const n of graph?.nodes??[]){
        if(n.scope||n.op==='function')continue
        if(n.op==='call')slots.add(n.field)
        if(['set','add','multiply','read','branch'].includes(n.op))slots.add(n.key)
        if(n.source)slots.add(n.source)
        for(const arg of [...(n.args||[]),...(n.operands||[])])if(arg.source)slots.add(arg.source)
    }
    return slots
}

export function ruleReferences(doc,text){
    const result=[]
    for(const [key,field] of Object.entries(doc?.inputs??{})){
        const to=signal(field)?abilities:logic
        if(typeof field!=='string'||to===logic&&!field.startsWith('logic.'))continue
        const offset=text.indexOf(JSON.stringify(field))
        result.push({from:behavior,to,field,entity:key,offset,...position(text,offset)})
    }
    return result
}

/** Read open buffers before the disk index. A missing indexed document is checked by the SDK. */
export function preflight(files,source){
    const parsed=new Map(),issues=[]
    for(const [path,[,decode]] of formats){
        if(!files.has(path))continue
        const text=source(path)
        if(text==null)continue
        try{parsed.set(path,decode(text))}
        catch(e){issues.push(issue(path,e.message,text,e.offset??Number(e.message.match(/position (\d+)/)?.[1]??0)))}
    }
    if(parsed.has(behavior)){
        const keys=variables(parsed.get(logic))
        const text=source(behavior)
        for(const ref of ruleReferences(parsed.get(behavior),text)){
            if(files.has(ref.to)&&!parsed.has(ref.to))continue
            if(ref.to===abilities){
                const {kind,key}=signal(ref.field)
                if(!available(parsed.get(abilities),kind,key)){
                    const title=tr('技能来源未声明','Undeclared ability source')
                    issues.push(issue(behavior,title+' · '+ref.field,text,ref.offset))
                }
                continue
            }
            if(keys.has(ref.field.slice(6)))continue
            issues.push(issue(behavior,tr('黑板键 ','Blackboard key ')+ref.entity+tr(' 引用了未声明的变量 ',' references undeclared variable ')+ref.field,text,ref.offset))
        }
    }
    return issues
}
