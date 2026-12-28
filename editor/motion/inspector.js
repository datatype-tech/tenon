function field(key,label,value,options,update) {
    const row=document.createElement('label');
    row.textContent=label;
    const menu=Array.isArray(options) && typeof value!=='number';
    const input=document.createElement(menu?'select':'input');
    input.name=key;
    if (menu) for (const option of options) {
        const [v,text]=Array.isArray(option)?option:[option,option];
        input.add(new Option(text,v));
    }
    else if (typeof value==='number') {
        input.type='number';input.step='any';
        if (options) [input.min,input.max]=options;
    }
    input.value=String(value);
    input.onchange=()=>{
        const next=typeof value==='number'?input.valueAsNumber:input.value;
        change(g=>update(g,next));
    };
    row.append(input);
    $('fields').append(row);
}
function action(id,label,fn) {
    const button=document.createElement('button');
    button.textContent=label;button.id=id;button.onclick=fn;
    $('actions').append(button);
    return button;
}
function editNode(i) {
    const s=graph.states[i];
    $('heading').textContent='状态属性';
    $('chosen').textContent=s.name;
    field('name','状态名称',s.name,null,(g,name)=>{
        g.states[i].name=name;
        if (g.entry===s.name) g.entry=name;
        for (const e of g.transitions) {
            if (e.from===s.name) e.from=name;
            if (e.to===s.name) e.to=name;
        }
    });
    field('clip','动作片段',s.clip,[...clips.keys()],(g,v)=>g.states[i].clip=v);
    field('speed','播放倍率',s.speed,[0.000001,100],(g,v)=>g.states[i].speed=v);
    field('loop','播放方式',s.loop,[['true','循环'],['false','播放一次']],(g,v)=>g.states[i].loop=v==='true');
    action('setEntry','设为入口',()=>change(g=>g.entry=s.name)).disabled=s.name===graph.entry;
    action('preview','从该状态播放',()=>{reset(s.name);running=true;drawPose();});
    $('remove').disabled=graph.states.length<=1;
    $('remove').onclick=()=>change(g=>{
        g.states.splice(i,1);
        g.transitions=g.transitions.filter(e=>e.from!==s.name && e.to!==s.name);
        if (g.entry===s.name) g.entry=g.states[0].name;
    },{kind:'state',index:0});
}
function editEdge(i) {
    const edge=graph.transitions[i],names=graph.states.map(s=>s.name);
    $('heading').textContent='过渡属性';
    $('chosen').textContent='#'+(i+1);
    const add=(key,text,opts)=>field(key,text,edge[key],opts,(g,v)=>g.transitions[i][key]=v);
    add('from','起点',[['*','任意状态'],...names.filter(n=>n!==edge.to)]);
    add('to','终点',names.filter(n=>n!==edge.from));
    field('test','条件',edge.test,[['always','自动'],['event','触发事件'],...Object.keys(compare)],(g,v)=>{
        const e=g.transitions[i], before=e.test;
        e.test=v;
        if (v==='always') delete e.input;
        else if (before==='always' || (before==='event')!==(v==='event')) {
            let name=v==='event'?'trigger':'value';
            while (graph.transitions.some(t=>t.input===name && (t.test==='event')!==(v==='event'))) name+='_';
            e.input=name;
        }
        if (v==='always'||v==='event') delete e.value;
    });
    if (edge.test!=='always') add('input',edge.test==='event'?'事件名':'参数名',null);
    if ('value' in edge) add('value','阈值',null);
    add('exit','最早退出比例 (0–1)',[0,1]);
    add('fade','渐变秒数',[0,60]);
    const shift=dir=>change(g=>{
        const [e]=g.transitions.splice(i,1);
        g.transitions.splice(i+dir,0,e);
    },{kind:'edge',index:i+dir});
    action('earlier','↑ 提高优先级',()=>shift(-1)).disabled=i===0;
    action('later','↓ 降低优先级',()=>shift(1)).disabled=i===graph.transitions.length-1;
    $('remove').disabled=false;
    $('remove').onclick=()=>change(g=>g.transitions.splice(i,1),{kind:'state',index:0});
}
function inspect() {
    $('fields').replaceChildren();
    $('actions').replaceChildren();
    if (selection.kind==='state') editNode(selection.index);
    else editEdge(selection.index);
    $('connect').disabled=graph.states.length<2;
    $('undo').disabled=!undo.length;
    $('redo').disabled=!redo.length;
}
$('fields').onsubmit=e=>e.preventDefault();
