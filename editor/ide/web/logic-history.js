/** Keep a bounded prefix of a simulation batch. Call frames have identity even when
 * two invocations enter the same function with the same arguments in one tick.
 */
export class LogicHistory{
    rows=[]
    total=0
    static capacity=4096

    /** Retain one starting state per recorded tick. Local variables are scoped to their call. */
    begin(tick,registers,outputs,command){
        this.scope=null
        this.base=this.rows.length<LogicHistory.capacity?
            {tick,start:this.rows.length,registers:new Map(registers),outputs:new Map(outputs),command:{...command}}:null
    }

    /** Changes are replayed in the inspector without invoking the simulator a second time. */
    mark(node,value,next=node.next,kind=node.op){
        this.total++
        if(this.rows.length===LogicHistory.capacity)return
        const row={base:this.base,id:node.id,kind,key:node.key,value,next,scope:this.scope,depth:this.scope?.depth||0}
        this.rows.push(row)
        return row
    }

    enter(call,fn,values){
        const row=this.mark(call,values.get(fn.key),fn.id)
        if(!row)return
        row.args=new Map(values)
        this.scope={fn:fn.id,caller:call.id,parent:this.scope,depth:row.depth+1,start:this.rows.length-1,args:row.args}
    }

    leave(call,value,registers){
        if(this.rows.length<LogicHistory.capacity)this.scope=this.scope.parent
        this.write(call,'variable',call.field,registers.get(call.field),value,'result')
    }

    write(node,dest,key,before,value,kind=node.op){
        const row=this.mark(node,value,node.next,kind)
        if(row)Object.assign(row,{dest,key,before})
    }

    /** Rebuild variables after one operation. Never expose simulator-owned mutable maps.
     * @param index Zero-based operation number in the current batch.
     * @returns All active call frames, including the global state, or null for a missing step.
     */
    inspect(index){
        if(!Number.isInteger(index)||index<0||index>=this.rows.length)return null
        const row=this.rows[index],base=row.base
        const registers=new Map(base.registers),outputs=new Map(base.outputs)
        const command=new Map(Object.entries(base.command))
        const frames=new Map([[null,registers]])
        const stack=[],values=new Map()
        for(let scope=row.scope;scope;scope=scope.parent){
            const local=new Map(scope.args)
            frames.set(scope,local)
            stack.push({scope,local})
        }
        for(let i=base.start;i<=index;i++){
            const step=this.rows[i]
            if(step.kind==='math'&&step.scope===row.scope){
                const last=values.get(step.id)
                if(last){
                    last.count++
                    last.value=step.value
                }else values.set(step.id,{value:step.value,first:step.value,count:1,consumer:step.next})
            }
            if(step.dest==='variable')frames.get(step.scope)?.set(step.key,step.value)
            else if(step.dest==='entity')outputs.set(step.key,step.value)
            else if(step.dest==='command')command.set(step.key,step.value)
        }
        return {row,registers,outputs,command,stack,values}
    }

    /** Step over a call to see its write-back. Step out stops at the calling node. */
    advance(index,mode){
        const row=this.rows[index]
        if(!row)return -1
        if(mode==='previous')return index-1
        if(mode==='next')return index+1<this.rows.length?index+1:-1
        if(mode!=='over'&&mode!=='out')return -1
        const depth=row.depth-(mode==='out'?1:0)
        if(depth<0)return -1
        for(let i=index+1;i<this.rows.length;i++)if(this.rows[i].depth<=depth)return i
        return -1
    }

    /** Wrap the node search once. A second visit to a call is distinct from its return. */
    find(id,after=-1){
        for(let i=1;i<=this.rows.length;i++){
            const index=(after+i)%this.rows.length
            const row=this.rows[index]
            if(row.id===id&&row.kind!=='result')return index
        }
        return -1
    }
}
