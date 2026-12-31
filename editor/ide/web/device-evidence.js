/** Read a local Tenon launcher export. No report is treated as authorization to launch a game. */
const sizes={single:1,pair:4,modes:5,frames:7,matrix:20}
const modes=['quality','balanced','performance','ultra-performance','dlaa']
const frames=['off','auto','2x','3x','4x','5x','6x']
const statuses=['ready','unsupported','failed','conflict','timeout','missing','window','reflex']
const keys=['width','height','mode','rays','model','frames','target','refresh','reflex']
const flag=x=>typeof x==='boolean'
const object=x=>!!x&&typeof x==='object'&&!Array.isArray(x)
const number=(x,min,max)=>Number.isSafeInteger(x)&&x>=min&&x<=max
const text=(s,re)=>typeof s==='string'&&re.test(s)

export function requireValue(condition){
    if(!condition)throw Error('Invalid launcher report')
}

export function checkGame(name){
    requireValue(text(name,/^[a-z][a-z0-9-]{0,47}$/))
    return name
}

/** The full plan identifies a result. Width or a refresh target can differ at the same height. */
export function planKey(p){
    requireValue(object(p)&&flag(p.rays)&&number(p.width,32,8192)&&number(p.height,32,8192))
    requireValue(modes.includes(p.mode)&&frames.includes(p.frames)&&['off','auto','on','boost'].includes(p.reflex))
    requireValue(p.model==='default'||text(p.model,p.rays?/^[DEF]$/:/^[JKLM]$/))
    requireValue(p.target===0||(p.mode!=='dlaa'&&number(p.target,30,1000)))
    requireValue(p.refresh===0||(p.frames==='auto'&&number(p.refresh,30,1000)))
    return keys.map(k=>p[k]).join('/')
}

function windowEvidence(w,p,limit){
    requireValue(object(w)&&w.rendered===3&&number(w.resets,1,w.rendered))
    const cap=p.frames==='off'?1:p.frames==='auto'?Number(limit):parseInt(p.frames)
    requireValue(number(cap,1,6)&&number(w.generated,0,(w.rendered-w.resets)*(cap-1)))
    if(p.frames!=='auto'&&cap>1){
        requireValue(cap<=Number(limit)&&w.generated%(cap-1)===0)
    }
}

function validateReport(row,windowed){
    const {plan:p,report:r,phase,recorder}=row
    requireValue(object(r)&&statuses.includes(r.status))
    requireValue(flag(recorder)&&recorder===(r.test??false)&&(r.test===undefined||flag(r.test)))
    const passed=r.status==='ready'
    const rendered=passed&&windowed
    requireValue(phase===(rendered?'window':passed?'initialization':'unverified'))
    if(passed){
        requireValue(text(r.input,/^[1-9]\d{0,4}x[1-9]\d{0,4}$/))
        const [w,h]=r.input.split('x').map(Number)
        requireValue(w<=p.width&&h<=p.height&&(p.mode!=='dlaa'||(w===p.width&&h===p.height)))
        if(p.frames!=='off')requireValue(text(r.limit,/^[2-6]$/)&&
            (p.frames==='auto'||parseInt(p.frames)<=Number(r.limit)))
    }
    if(rendered)windowEvidence(r.window,p,r.limit)
    else requireValue(r.window===undefined)
    for(const field of ['input','maximum','minimum']){
        if(r[field]!==undefined)requireValue(text(r[field],/^\d{1,5}x\d{1,5}$/))
    }
    if(r.adapter!==undefined)requireValue(text(r.adapter,/^[^\x00-\x1f]{1,256}$/))
    if(r.driver!==undefined)requireValue(text(r.driver,/^\d{1,10}$/))
    if(r.reason!==undefined)requireValue(text(r.reason,/^0x[0-9a-fA-F]{8}$/))
    if(r.limit!==undefined)requireValue(text(r.limit,/^[0-6]$/))
    if(r.reflex!==undefined)requireValue(['off','on','boost'].includes(r.reflex))
    for(const field of ['allocated','estimate']){
        if(r[field]!==undefined)requireValue(text(r[field],/^\d{1,20}$/))
    }
    return passed
}

/** Check the summary against every completed item. Stopped batches contain no placeholder failures. */
export function deviceEvidence(doc){
    requireValue(object(doc)&&doc.format==='tenon.device-check.v1'&&flag(doc.windowed))
    requireValue(typeof doc.scope==='string'&&Object.hasOwn(sizes,doc.scope)&&doc.requested===sizes[doc.scope])
    requireValue(Array.isArray(doc.rows)&&number(doc.rows.length,1,doc.requested))
    requireValue(doc.completed===doc.rows.length&&doc.interrupted===(doc.completed<doc.requested))
    checkGame(doc.game)
    const rows=new Map()
    let passed=0,recorders=0
    for(const row of doc.rows){
        const key=planKey(row.plan)
        requireValue(!rows.has(key))
        if(validateReport(row,doc.windowed)){
            passed++
            if(row.recorder)recorders++
        }
        rows.set(key,row)
    }
    requireValue(doc.passed===passed&&doc.recorderPasses===recorders&&doc.windowPasses===(doc.windowed?passed:0))
    return {...doc,rows}
}

/** Never match unrelated games, window and initialization runs, or recorder and ordinary results. */
export function matchEvidence(a,b){
    if(b)requireValue(a.game===b.game&&a.windowed===b.windowed)
    const keys=new Set([...a.rows.keys(),...(b?.rows.keys()||[])])
    return [...keys].map(key=>{
        const left=a.rows.get(key),right=b?.rows.get(key)
        const comparable=!!(left&&right&&left.recorder===right.recorder)
        const changed=comparable&&left.report.status!==right.report.status
        return {plan:(left||right).plan,left,right,comparable,changed}
    })
}
