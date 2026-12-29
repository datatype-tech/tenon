const undo=[],redo=[];
const snapshot=()=>({graph,selection});
function note(text,failed=false) {
    $('message').textContent=text;
    $('message').className=failed?'error':'';
}
function render() {
    $('title').textContent=model.title+(graph.layers?.length?' · 仅预览基础层 · 请在项目编辑器中编辑图层':'');
    drawBoard();drawSignals();inspect();drawPose();
}
function select(kind,index) {
    selection={kind,index};
    drawBoard();inspect();drawPose();
}
function accept(next,picked,message) {
    undo.push(snapshot());
    if (undo.length>60) undo.shift();
    redo.length=0;
    graph=next;
    selection=picked;
    reset();
    render();
    note(message);
}
function change(fn,picked=selection) {
    try {
        const next=structuredClone(graph);
        fn(next);
        accept(readGraph(next),picked,'变更已应用，导出后可在项目中使用');
    } catch (err) {
        render();
        note(err.message,true);
    }
}
function restore(list,other,message) {
    if (!list.length) return;
    other.push(snapshot());
    ({graph,selection}=list.pop());
    reset();render();note(message);
}
$('undo').onclick=()=>restore(undo,redo,'已撤销');
$('redo').onclick=()=>restore(redo,undo,'已重做');
$('fit').onclick=fit;
$('add').onclick=()=>change(g=>{
    const n=g.states.length;
    let i=n;
    while (stateNamed('State'+(i+1))) i++;
    let p=0;
    const x=()=>46+p%3*272, y=()=>48+Math.floor(p/3)*164;
    while (g.states.some(s=>Math.abs(s.x-x())<175 && Math.abs(s.y-y())<90)) p++;
    g.states.push({name:'State'+(i+1),clip:model.clips[n%clips.size].name,x:x(),y:y()});
},{kind:'state',index:graph.states.length});
$('connect').onclick=()=>change(g=>{
    const name=selection.kind==='state'?g.states[selection.index].name:g.transitions[selection.index].to;
    const next=g.states.find(s=>s.name!==name && !g.transitions.some(e=>e.from===name && e.to===s.name))||
        g.states.find(s=>s.name!==name);
    g.transitions.push({from:name,to:next.name,exit:1,fade:0.15});
},{kind:'edge',index:graph.transitions.length});
$('open').onclick=()=>$('file').click();
$('file').onchange=async()=>{
    const file=$('file').files[0];
    if (!file) return;
    try {
        if (file.size>1048576) throw Error('超出 1 MiB 的文件上限');
        const next=readGraph(JSON.parse(await file.text()));
        accept(next,{kind:'state',index:next.states.findIndex(s=>s.name===next.entry)},'已导入 '+file.name);
    } catch (err) {note(err.message,true);}
    $('file').value='';
};
$('save').onclick=()=>{
    const link=document.createElement('a');
    const blob=new Blob([JSON.stringify(graph)],{type:'application/json'});
    link.download=model.title.replace(/\.[^.]*$/,'')+'.tnam';
    link.href=URL.createObjectURL(blob);
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),1000);
    note('导出 '+link.download+' · 可通过 tenon motion --check 复核');
};
window.addEventListener('keydown',e=>{
    if (!(e.ctrlKey||e.metaKey)||/INPUT|SELECT/.test(e.target.tagName)) return;
    const k=e.key.toLowerCase();
    if (k==='z'||k==='s') {
        e.preventDefault();
        $(k==='s'?'save':e.shiftKey?'redo':'undo').click();
    }
});
$('title').textContent=model.title;
$('boneCount').textContent=model.parents.length+' 节点 · '+clips.size+' 动作';
reset();render();
requestAnimationFrame(animate);
document.body.dataset.ready='true';
