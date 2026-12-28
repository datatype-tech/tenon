const tag=(text,n=17)=>[...text].length<=n?text:[...text].slice(0,n-1).join('')+'…';
const edgeText=e=>e.test==='always'?'自动':e.test==='event'?'◆ '+e.input:e.input+' '+e.test+' '+e.value;
function keyboard(el,fn) {
    el.onkeydown=ev=>{if (ev.key==='Enter'||ev.key===' ') {ev.preventDefault();fn();}};
}
function selected(kind,i) {
    return selection.kind===kind&&selection.index===i;
}
function fit() {
    const xs=graph.states.map(s=>s.x), ys=graph.states.map(s=>s.y);
    const l=Math.min(0,...xs.map(x=>x-26)), t=Math.min(0,...ys.map(y=>y-34));
    const w=Math.max(800,...xs.map(x=>x+202))-l, h=Math.max(360,...ys.map(y=>y+122))-t;
    $('map').setAttribute('viewBox',[l,t,w,h].join(' '));
}
function drawPaths() {
    const paths=$('paths');
    paths.replaceChildren();
    const used=new Map();
    graph.transitions.forEach((e,i)=>{
        const b=stateNamed(e.to), a=stateNamed(e.from);
        const g=svg('g',{tabindex:0,role:'button',class:selected('edge',i)?'on':'',
            'aria-label':e.from+' → '+e.to},paths);
        g.onclick=()=>select('edge',i);
        keyboard(g,g.onclick);
        const key=JSON.stringify([e.from,e.to]);
        const lane=used.get(key)||0;
        used.set(key,lane+1);
        let d,x,y;
        if (a) {
            const dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy)||1;
            const tx=dx/len,ty=dy/len;
            const across=Math.abs(tx)*37>Math.abs(ty)*83;
            const offset=15+Math.min(3,lane)*4;
            const px=across?Math.sign(tx)*84:0, py=across?0:Math.sign(ty)*38;
            const ox=across?0:Math.sign(ty)*offset,oy=across?-Math.sign(tx)*offset:0;
            const ax=a.x+83+px+ox,ay=a.y+37+py+oy;
            const bx=b.x+83-px+ox,by=b.y+37-py+oy;
            const cx=(ax+bx)/2+ty*(12+lane*35),cy=(ay+by)/2-tx*(12+lane*35);
            d='M'+ax+' '+ay+'Q'+cx+' '+cy+' '+bx+' '+by;
            x=(ax+bx+2*cx)/4;
            y=(ay+by+2*cy)/4;
        } else {
            d='M'+(b.x-103)+' '+(b.y+37)+'h101';
            x=b.x-55;y=b.y+37;
            svg('text',{'text-anchor':'end',x:b.x-111,y:y+5},g,'任意状态');
        }
        svg('path',{d,class:'hit'},g);
        svg('path',{d,class:'line'},g);
        svg('text',{x,y:y-6,'text-anchor':'middle'},g,tag(edgeText(e).replace(' >= ',' ≥ ').replace(' <= ',' ≤ ').replaceAll(' ',''),14));
    });
}
function drag(el,i,ev) {
    if (ev.button!==0 || !ev.isPrimary) return;
    const node=graph.states[i],original={...node}, map=$('map');
    const local=e=>new DOMPoint(e.clientX,e.clientY).matrixTransform(map.getScreenCTM().inverse());
    const start=local(ev);
    el.setPointerCapture(ev.pointerId);
    el.onpointermove=e=>{
        const p=local(e);
        node.x=Math.round(original.x+p.x-start.x);node.y=Math.round(original.y+p.y-start.y);
        el.setAttribute('transform','translate('+node.x+','+node.y+')');
        drawPaths();
    };
    el.onpointerup=()=>{
        const x=node.x,y=node.y;
        Object.assign(node,original);
        if (x!==node.x||y!==node.y) change(g=>Object.assign(g.states[i],{x,y}),{kind:'state',index:i});
        else select('state',i);
    };
    el.onpointercancel=()=>{Object.assign(node,original);drawBoard();};
}
function drawBoard() {
    fit(); drawPaths();
    const nodes=$('nodes');
    nodes.replaceChildren();
    graph.states.forEach((s,i)=>{
        const g=svg('g',{transform:'translate('+s.x+','+s.y+')',class:selected('state',i)?'on':'',
            tabindex:0,role:'button','aria-label':s.name},nodes);
        svg('rect',{width:166,height:74,rx:10},g);
        svg('circle',{cx:18,cy:24,r:4,class:'led'},g);
        svg('text',{x:31,y:29},g,tag(s.name,13));
        svg('text',{x:15,y:55,class:'sub'},g,tag(s.clip,13)+' · '+s.speed+'×');
        if (s.name===graph.entry) svg('text',{x:6,y:-9,class:'origin'},g,'入口');
        g.onpointerdown=e=>drag(g,i,e);
        keyboard(g,()=>select('state',i));
    });
    $('entry').textContent='入口  /  '+graph.entry;
    $('count').textContent=graph.states.length+' 个状态';
    $('pick').replaceChildren(...graph.states.map((s,i)=>new Option(s.name,String(i),false,selected('state',i))));
    $('pick').onchange=()=>select('state',+$('pick').value);
    $('list').replaceChildren();
    graph.transitions.forEach((e,i)=>{
        const button=document.createElement('button');
        button.className='row'+(selected('edge',i)?' on':'');
        button.onclick=()=>select('edge',i);
        for(const text of [i+1,e.from==='*'?'任意':e.from,e.to,edgeText(e),+(e.exit*100).toFixed(2)+'%',e.fade+' s']){
            const cell=document.createElement('span');
            cell.textContent=cell.title=String(text);
            button.append(cell);
        }
        $('list').append(button);
    });
}
