function svg(tag,attrs,parent,txt) {
    const el=document.createElementNS('http://www.w3.org/2000/svg',tag);
    for (const [key,value] of Object.entries(attrs)) el.setAttribute(key,value);
    if (txt!==undefined) el.textContent=txt;
    parent.append(el);
    return el;
}
const bounds={lo:[Infinity,Infinity,Infinity],hi:[-Infinity,-Infinity,-Infinity]};
for (const clip of model.clips) for (const pose of clip.frames) pose.forEach((n,i)=>{
    const j=i%3;
    bounds.lo[j]=Math.min(n,bounds.lo[j]);
    bounds.hi[j]=Math.max(n,bounds.hi[j]);
});
const center=bounds.lo.map((n,i)=>(n+bounds.hi[i])/2);
const scale=177/Math.max(1,...bounds.lo.map((n,i)=>bounds.hi[i]-n));
const poseView=$('pose');
for (let i=-6;i<=6;i++) {
    svg('path',{d:'M'+(170+i*15)+' 181L'+(170+i*36)+' 233',stroke:'#384441'},poseView);
    if (i>=0) svg('path',{d:'M30 '+(181+i*i*1.5)+'h280',stroke:'#35403e'},poseView);
}
const bones=model.parents.map(p=>p<0?null:svg('line',{'stroke-width':2.7,'stroke-linecap':'round',stroke:'#c7ded8'},poseView));
const joints=model.parents.map(()=>svg('circle',{r:2.35,fill:'#e7ba7e',stroke:'#584938','stroke-width':0.6},poseView));
function drawPose() {
    const angle=+$('angle').value*Math.PI/180;
    const {phase,points}=frame(active,elapsed);
    const positions=joints.map((joint,i)=>{
        const x=(points[3*i]-center[0])*scale, y=(points[3*i+1]-center[1])*scale;
        const z=(points[3*i+2]-center[2])*scale;
        const u=170+x*Math.cos(angle)-z*Math.sin(angle);
        const v=111-y+(x*Math.sin(angle)+z*Math.cos(angle))*0.12;
        joint.setAttribute('cx',u);
        joint.setAttribute('cy',v);
        return [u,v];
    });
    bones.forEach((line,i)=>{
        if (!line) return;
        const a=positions[i],b=positions[model.parents[i]];
        for (const [k,v] of Object.entries({x1:a[0],y1:a[1],x2:b[0],y2:b[1]})) line.setAttribute(k,v);
    });
    $('playing').textContent=active.name;
    $('now').textContent=(elapsed<fade?'混合中':running?'播放中':'已暂停')+'  /  '+active.clip;
    $('seconds').textContent=elapsed.toFixed(2)+' s';
    $('playhead').value=phase*1000;
    $('pause').textContent=running?'暂停':'播放';
    for (const [i,g] of Array.from($('nodes').children).entries()) g.classList.toggle('live',graph.states[i]===active);
}
function drawSignals() {
    const types=new Map();
    for (const e of graph.transitions) if (e.input) types.set(e.input,e.test==='event');
    $('signals').replaceChildren();
    for (const key of signals.keys()) if (!types.has(key)||types.get(key)) signals.delete(key);
    for (const [key,event] of types) {
        const el=document.createElement(event?'button':'label');
        if (event) {
            el.textContent='触发 '+key;
            el.onclick=()=>{pulses.add(key);tick(0);drawPose();};
        } else {
            el.textContent=key;
            const input=document.createElement('input');
            input.type='number';input.step='0.1';input.value=signals.get(key)||0;
            input.oninput=()=>{if (Number.isFinite(input.valueAsNumber)) signals.set(key,input.valueAsNumber);};
            el.append(input);
        }
        $('signals').append(el);
    }
    if (!types.size) $('signals').textContent='添加过渡条件后可测试输入';
}
$('pause').onclick=()=>{running=!running;drawPose();};
$('reset').onclick=()=>{signals.clear();reset();drawSignals();drawPose();};
$('angle').oninput=drawPose;
$('playhead').oninput=()=>{
    running=false;
    fade=0;
    elapsed=clips.get(active.clip).duration*Math.min(0.999999,+$('playhead').value/1000)/active.speed;
    drawPose();
};
let last=0;
function animate(now) {
    if (running && now-last>=1000/45) {
        tick(Math.min(0.1,(now-last)/1000));
        drawPose();
        last=now;
    }
    if (!running) last=now;
    requestAnimationFrame(animate);
}
