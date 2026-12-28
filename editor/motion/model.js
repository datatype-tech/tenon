const $ = id => document.getElementById(id);
const source = JSON.parse($('source').textContent);
const model = source.model;
const clips = new Map(model.clips.map(c=>[c.name,c]));
const readGraph=doc=>normalizeGraph(doc,clips);
let graph=readGraph(source.graph);
let selection={kind:'state',index:graph.states.findIndex(s=>s.name===graph.entry)};
const stateNamed=name=>graph.states.find(s=>s.name===name);
const signals=new Map(), pulses=new Set();
let running=true, active, elapsed=0, fade=0, previous=null;
function reset(name=graph.entry) {
    active=stateNamed(name);
    elapsed=fade=0;
    pulses.clear();
    previous=null;
}
function frame(node,time) {
    const clip=clips.get(node.clip);
    const raw=clip.duration>0?time*node.speed/clip.duration:1;
    const phase=node.loop?raw%1:Math.min(1,raw);
    const f=(clip.frames.length-1)*phase, i=Math.floor(f), t=f-i;
    const a=clip.frames[i], b=clip.frames[i+1]||a;
    const w=fade?Math.min(time/fade,1):1, mix=w*w*(3-2*w);
    const points=a.map((n,j)=>{
        const x=n+(b[j]-n)*t;
        return previous && mix<1?previous[j]+(x-previous[j])*mix:x;
    });
    return {raw,phase,points};
}
function tick(delta) {
    elapsed+=delta;
    const pose=frame(active,elapsed);
    for (const e of graph.transitions) {
        if ((e.from!=='*' && e.from!==active.name) || e.to===active.name || pose.raw<e.exit) continue;
        if (e.test==='event' ? !pulses.has(e.input) :
            e.test!=='always' && !compare[e.test](signals.get(e.input)||0,e.value)) continue;
        previous=pose.points;
        active=stateNamed(e.to);
        elapsed=0;
        fade=e.fade;
        break;
    }
    pulses.clear();
}
