const $ = id => document.getElementById(id);
const source = JSON.parse($('source').textContent);
const model = source.model;
const clips = new Map(model.clips.map(c=>[c.name,c]));
const compare = {
    '>':(a,b)=>a>b, '>=':(a,b)=>a>=b, '<':(a,b)=>a<b, '<=':(a,b)=>a<=b,
    '==':(a,b)=>a===b, '!=':(a,b)=>a!==b
};
const operators = ['always','event',...Object.keys(compare)];
const bytes = name => new TextEncoder().encode(name).length;
const validLabel = name => typeof name==='string' && name!=='' && name!=='*' && bytes(name)<=128;
function requireFields(o, keys) {
    if (!o || typeof o!=='object' || Array.isArray(o) || Object.keys(o).some(k=>!keys.includes(k)))
        throw Error('文件中含有未知字段');
}
function readGraph(doc) {
    requireFields(doc,['states','transitions','entry','version']);
    if (doc.version!==1 || !Array.isArray(doc.states) || !doc.states.length || doc.states.length>256 ||
        !Array.isArray(doc.transitions) || doc.transitions.length>2048)
        throw Error('仅支持第 1 版，最多 256 个状态、2048 条过渡');
    const names=new Set(), signals=new Map();
    const states=doc.states.map((state,i)=>{
        requireFields(state,['name','clip','speed','loop','x','y']);
        const s={loop:true,speed:1,x:46+i%3*272,y:48+Math.floor(i/3)*164,...state};
        if (!validLabel(s.name) || names.has(s.name)) throw Error('状态名为空、过长或重复');
        names.add(s.name);
        if (!clips.has(s.clip)) throw Error('模型中没有动作 '+s.clip);
        if (![s.x,s.y,s.speed].every(Number.isFinite) || !(s.speed>0 && s.speed<=100) || typeof s.loop!=='boolean')
            throw Error('请检查节点位置、循环和播放倍率');
        return s;
    });
    if (!names.has(doc.entry)) throw Error('请选择入口状态');
    const transitions=doc.transitions.map(edge=>{
        requireFields(edge,['from','to','fade','exit','test','input','value']);
        const e={exit:0,fade:0.12,test:'always',...edge};
        if (!(names.has(e.from)||e.from==='*') || !names.has(e.to) || e.from===e.to)
            throw Error('过渡需连接不同的状态');
        if (!operators.includes(e.test) || ![e.exit,e.fade].every(Number.isFinite) ||
            e.exit<0 || e.exit>1 || e.fade<0 || e.fade>60) throw Error('请检查过渡条件、退出比例和渐变秒数');
        if (e.test!=='always') {
            if (!validLabel(e.input)) throw Error('请填写信号名');
            const event=e.test==='event';
            if (signals.has(e.input) && signals.get(e.input)!==event) throw Error('事件和数值不能使用相同名称');
            signals.set(e.input,event);
            if (!event) {
                if (!('value' in e)) e.value=0;
                if (!Number.isFinite(e.value)) throw Error('请填写阈值');
            }
        }
        if ((e.test==='always' && 'input' in e) || (['always','event'].includes(e.test) && 'value' in e))
            throw Error('过渡含有多余的条件字段');
        return e;
    });
    if (signals.size>256) throw Error('超过 256 个信号');
    const result={version:1,entry:doc.entry,states,transitions};
    if (bytes(JSON.stringify(result))>1048576) throw Error('超出 1 MiB 的文件上限');
    return result;
}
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
