/** Fixed-step preview matching engine.abilities. Frame numbers, costs and pulses are integral.
 * Events are recreated each step so observers cannot accidentally replay an old cue.
 */
export function actor(doc){
    const index=(rows,make)=>new Map(rows.map(row=>[row.id,make(row)]))
    const stats=index(doc.attributes,a=>({base:a.value??a.max,bonus:0,min:a.min??0,max:a.max}))
    const timers=index(doc.abilities,()=>({cooldown:0,casting:0,down:false,fired:false,reason:''}))
    const active=new Map(),flags=new Set(),effects=index(doc.effects,e=>e),grants=new Map()
    let tick=0,events=[]
    const tagged=key=>flags.has(key)||grants.get(key)>0
    const clamp=(a,v)=>Math.min(a.max,Math.max(a.min,v))
    function change(key,amount){
        const a=stats.get(key)
        a.base=clamp(a,a.base+amount)
    }
    function read(kind,key){
        if(kind==='tag')return Number(tagged(key))
        if(kind==='attribute'){
            const a=stats.get(key)
            return a?clamp(a,a.base+a.bonus):0
        }
        if(kind==='remaining'||kind==='stacks')return active.get(key)?.[kind]??0
        return Number(timers.get(key)?.[kind]??0)
    }
    const emit=(phase,item,amount)=>events.push({phase,id:item.id,cue:item.cue??'',amount})
    const setTag=(tag,n)=>grants.set(tag,(grants.get(tag)??0)+n)
    function grant(id){
        const e=effects.get(id),a=stats.get(e.attribute)
        if(!e.duration){
            change(e.attribute,e.amount)
            emit('instant',e,e.amount)
            return
        }
        const prior=active.get(id)
        const current=prior??{stacks:0,pulse:e.period??0,remaining:e.duration}
        if(!prior){
            active.set(id,current)
            if(e.tag)setTag(e.tag,1)
        }
        if(e.policy!=='keep')current.remaining=e.duration
        if(current.stacks<(e.stacks??1)){
            current.stacks++
            if(a&&!e.period)a.bonus+=e.amount
        }
        emit(prior?'refresh':'start',e,current.stacks)
    }
    function advance(){
        for(const a of doc.attributes)if(a.period&&tick%a.period===0)change(a.id,a.regen)
        for(const [id,s] of active){
            const e=effects.get(id)
            if(e.period&&!--s.pulse){
                change(e.attribute,e.amount*s.stacks)
                emit('pulse',e,e.amount*s.stacks)
                s.pulse=e.period
            }
            if(--s.remaining)continue
            if(e.attribute&&!e.period)stats.get(e.attribute).bonus-=e.amount*s.stacks
            if(e.tag)setTag(e.tag,-1)
            emit('expire',e,s.stacks)
            active.delete(id)
        }
    }
    const full=ids=>ids.some(id=>{
        const e=effects.get(id)
        return e.policy==='deny'&&read('stacks',id)>=(e.stacks??1)
    })
    function receive(a){
        if(!a.impacts?.length)return 'unknown'
        if(a.targetRequire?.some(tag=>!tagged(tag)))return 'require'
        if(a.targetBlock?.some(tagged))return 'block'
        if(full(a.impacts))return 'stacks'
        emit('impact',{id:a.id},a.impacts.length)
        a.impacts.forEach(grant)
        return ''
    }
    function reason(a){
        if(timers.get(a.id).cooldown)return 'cooldown'
        if(a.require?.some(tag=>!tagged(tag)))return 'require'
        if(a.block?.some(tagged))return 'block'
        const attr=stats.get(a.resource)
        if(attr&&attr.base-attr.min<a.cost)return 'cost'
        if(full(a.effects))return 'stacks'
        return ''
    }
    function use(a,s,cancel){
        s.reason=cancel?'cancel':reason(a)
        if(s.reason){
            if(s.casting)emit('cancel',a,s.casting)
            s.casting=0
            return
        }
        if(s.casting)s.casting--
        else if(a.windup){
            s.casting=a.windup
            emit('windup',a,s.casting)
        }
        if(s.casting)return
        if(a.resource)change(a.resource,-a.cost)
        s.cooldown=a.cooldown??0
        s.fired=true
        emit('commit',a,a.cost??0)
        a.effects.forEach(grant)
    }
    function step({buttons=[],request='',requests=[],cancel=''}={}){
        tick++
        events=[]
        advance()
        const output=new Set(buttons)
        for(const a of doc.abilities){
            const s=timers.get(a.id),down=!!a.button&&buttons.includes(a.button)
            s.reason=''
            s.fired=false
            if(s.cooldown)s.cooldown--
            if(s.casting||request===a.id||requests.includes(a.id)||down&&(a.trigger==='hold'||!s.down))use(a,s,cancel===a.id&&s.casting>0)
            if(a.button){
                if(s.fired)output.add(a.button)
                else output.delete(a.button)
            }
            s.down=down
        }
        return {tick,events,output}
    }
    function flag(name,on){
        if(!doc.tags?.includes(name))return false
        if(on)flags.add(name)
        else flags.delete(name)
        return true
    }
    return {read,reason,receive,step,flag,timers,active,stats,flags,get tick(){return tick}}
}

/** Simulate a contact in the same tick after both actors have advanced.
 * The game can also delay delivery while a projectile travels or choose another target.
 */
export function encounter(doc){
    const source=actor(doc),target=actor(doc)
    function step(input={}){
        const cast=source.step(input)
        const hit=target.step()
        const reasons=new Map()
        for(const a of doc.abilities)if(a.impacts?.length&&source.read('fired',a.id)){
            const reason=target.receive(a)
            if(reason)reasons.set(a.id,reason)
        }
        const events=[...cast.events,...hit.events.map(e=>({...e,target:true}))]
        for(const [id,reason] of reasons)events.push({id,phase:'resist',target:true,cue:'',amount:0,reason})
        return {...cast,events}
    }
    return {source,target,step}
}
