import {keyIndex,rounded} from './rig-data.js'

/** Edit an existing key at this time or insert a new one without overwriting its neighbours. */
export function insertKey(c,value,t){
    const entry=()=>c.type==='shape'?{value:value[0]}:{target:[...value]}
    if(!c.keys)c.keys=[{time:0,ease:'smooth',...c.type==='shape'?{value:c.value||0}:{target:[...(c.target||value)]}}]
    let i=keyIndex(c,t)
    if(i<0){
        c.keys.push({time:rounded(t),ease:'smooth',...entry()})
        c.keys.sort((a,b)=>a.time-b.time)
        i=keyIndex(c,t)
    }
    return c.keys[i]
}

export function setGoal(c,point,t,pole=false){
    if(pole){c.pole=point;return}
    const slot=c.keys?insertKey(c,point,t):c
    if(c.type==='shape')slot.value=point[0]
    else slot.target=point
}

export function ghost(v,g){
    const next=structuredClone(v.data)
    setGoal(next.controls[v.selected],g.point,v.time,g.pole)
    return next
}
