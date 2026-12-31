import {compare} from './logic-sim.js'

/** Execute a validated tree independently of the player's scene and the editor's undo history.
 * @param {object} doc A project or library behavior tree.
 * @returns {{step:Function, reply:Function, set:Function}} A fresh fixed-rate actor.
 */
export function actor(doc){
    const nodes=new Map(doc.nodes.map(n=>[n.id,n])),board=new Map(Object.entries(doc.blackboard))
    const due=new Map(),cursor=new Map()
    let tick=0,pending='',token=0,answer=null,previous=new Map()
    function reply(id,ok){
        if(!id||id!==token||answer!==null)return false
        answer=ok?1:0
        return true
    }
    function set(key,v){
        if(!board.has(key)||!Number.isFinite(v)||Math.abs(v)>1e6)return false
        board.set(key,v)
        return true
    }
    function step(input={}){
        tick++
        const states=new Map(),outputs=new Map()
        let kept=false,cancelled=0,last=''
        for(const [key,field] of Object.entries(doc.inputs??{})){
            const v=field==='tick'?tick:Number(input[field]??0)
            set(key,Number.isFinite(v)?Math.min(1e6,Math.max(-1e6,v)):0)
        }
        function visit(id){
            const result=evaluate(nodes.get(id))
            states.set(id,result)
            return result
        }
        function evaluate(n){
            const {op,id,key,children}=n,resume=previous.get(id)===2
            if(op==='selector'||op==='sequence'){
                const advance=op==='selector'?0:1
                for(let i=resume&&!n.reactive?cursor.get(id):0;i<children.length;i++){
                    cursor.set(id,i)
                    const result=visit(children[i])
                    if(result!==advance)return result
                }
                return advance
            }
            if(children){
                if(op==='cooldown'&&due.get(id)>tick){last=id;return 0}
                const result=visit(children[0])
                if(op==='invert'&&result!==2)return 1-result
                if(op==='cooldown'&&result===1)due.set(id,tick+n.ticks)
                if(op==='repeat'&&result===1){
                    const count=resume?cursor.get(id)+1:1
                    cursor.set(id,count)
                    if(count<n.count)return 2
                }
                return result
            }
            last=id
            if(op==='wait'){
                if(!resume)due.set(id,tick+n.ticks)
                return tick>=due.get(id)?1:2
            }
            if(op==='task'){
                if(id!==pending){cancelled=token;token=tick;pending=id;answer=null}
                if(answer===null){kept=true;return 2}
                token=0;pending=''
                return answer
            }
            const old=board.get(key),v=n.source?board.get(n.source):n.value
            if(op==='test')return Number(compare[n.test](old,v))
            if(op==='seek'&&Math.abs(v-old)>n.speed/60){
                board.set(key,old+(v>old?1:-1)*(n.speed/60))
                return 2
            }
            board.set(key,Math.min(1e6,Math.max(-1e6,op==='add'?old+v:v)))
            return 1
        }
        const result=visit(doc.root)
        if(!kept&&pending){cancelled=token;pending='';token=0}
        for(const b of doc.bindings??[])outputs.set(b.entity+'.'+b.field,board.get(b.key))
        previous=states
        return {tick,result,pending,token,cancelled,last,states:new Map(states),board:new Map(board),outputs}
    }
    return {step,reply,set}
}
