/** A static comparison of encoded-file working sets, independent of frame traces. */
function inspectWorld(node) {
    const panel=$('regionMap');
    panel.hidden=!node.world;
    panel.replaceChildren();
    if(panel.hidden) return;
    const {regions,budget,blocks}=node.world;
    const make=(tag,attrs)=>{
        const element=document.createElementNS('http://www.w3.org/2000/svg',tag);
        for(const [key,value] of Object.entries(attrs)) element.setAttribute(key,String(value));
        return element;
    };
    const toolbar=create('div','','route');
    const selection=label=>{
        const field=create('label',label), picker=create('select','');
        regions.forEach((row,i)=>picker.add(new Option(row.name,i)));
        picker.onchange=update;
        field.append(picker); toolbar.append(field);
        return picker;
    };
    const here=selection("当前区域");
    const swap=create('button','⇄');
    swap.setAttribute('aria-label','交换区域');
    toolbar.append(swap);
    const there=selection("目标区域");
    there.selectedIndex=regions.length>1?1:0;
    swap.disabled=regions.length<2;
    swap.onclick=()=>{
        const prior=here.selectedIndex;
        here.selectedIndex=there.selectedIndex;
        there.selectedIndex=prior;
        update();
    };
    const chart=make('svg',{viewBox:'0 0 740 212',role:'img','aria-label':'区域覆盖范围。向右为正 X，向下为正 Z'});
    const stats=create('div','','regionStats'), legend=create('p',''), layers=create('div','','layerList');
    stats.setAttribute('aria-live','polite');
    panel.append(toolbar,chart,stats,legend,layers);
    const axis=key=>[Math.min(...regions.map(r=>r[key]-r.radius)), Math.max(...regions.map(r=>r[key]+r.radius))];
    const [l,r]=axis('x'), [t,b]=axis('z');
    const turn=b-t>r-l;
    const zoom=Math.min(660/Math.max(1e-9,turn?b-t:r-l),157/Math.max(1e-9,turn?r-l:b-t));
    const point=zone=>{
        const x=zoom*(zone.x-(l+r)/2), z=zoom*(zone.z-(t+b)/2);
        return turn?[370-z,111+x]:[370+x,111+z];
    };
    const axes=turn?'−Z →   +X ↓':'+X →   +Z ↓';
    chart.setAttribute('aria-label',turn?'区域覆盖范围。向右为负 Z，向下为正 X':'区域覆盖范围。向右为正 X，向下为正 Z');
    function badge(label,amount,tip){
        const metric=create('div','');
        metric.append(create('small',label),create('b',size(amount)));
        metric.title=amount.toLocaleString()+' B · '+tip;
        stats.append(metric);
    }
    function showLayer(component,shared){
        const link=create('button',component.name);
        link.title=component.level+'   ('+component.pos.join(', ')+')';
        link.append(create('small',shared?'重叠':'进入'));
        link.onclick=()=>openNode(index.get(component.level));
        layers.append(link);
    }
    function update(){
        const a=regions[here.selectedIndex], c=regions[there.selectedIndex];
        chart.replaceChildren();stats.replaceChildren();layers.replaceChildren();
        const [sx,sy]=point(a), [dx,dy]=point(c);
        const ordered=[...regions.filter(v=>v!==a && v!==c),a];
        if(c!==a) ordered.push(c);
        for(const zone of ordered) {
            const [x,y]=point(zone);
            const color=zone===a?'#7cdfc1':zone===c?'#ffab8f':'#8c99b2';
            const g=make('g',{transform:'translate('+x+' '+y+')',class:'zone'});
            const radius=Math.max(3,zone.radius*zoom);
            const disc=make('circle',{r:radius,stroke:color,fill:color,'fill-opacity':(zone===a||zone===c) ? 0.12 : 0.035,
                'stroke-opacity':zone===a||zone===c?1:.46,'stroke-width':1.3});
            const title=make('title',{});
            title.textContent=zone.name+' · '+size(zone.bytes)+' · '+zone.layers.length+' 个子关卡';
            const dot=make('circle',{r:3.2,fill:color});
            g.append(title,disc,dot);
            g.onclick=()=>{there.selectedIndex=regions.indexOf(zone);update();};
            chart.append(g);
        }
        if(a!==c) chart.append(make('line',{x1:sx,y1:sy,x2:dx,y2:dy,stroke:'#f2e4cd','stroke-opacity':.7,
            'stroke-dasharray':'4 5','pointer-events':'none'}));
        const directions=make('text',{x:15,y:23,fill:'#a2afc0',class:'axes','pointer-events':'none'});
        directions.textContent=axes;chart.append(directions);
        const labels=sy<=dy?[[a,-14],[c,29]]:[[a,29],[c,-14]];
        for(const [zone,offset] of (a===c?labels.slice(0,1):labels)){
            const [x,y]=point(zone);
            const text=make('text',{x:Math.min(638,Math.max(102,x)),y:Math.max(24,Math.min(202,y+offset)),
                'text-anchor':'middle',fill:zone===a?'#a2f5da':'#ffbaa5','pointer-events':'none'});
            text.textContent=zone.name.length>14?zone.name.slice(0,13)+'…':zone.name;
            chart.append(text);
        }
        const resident=new Set(a.files);
        const incoming=c.files.filter(id=>!resident.has(id)).map(id=>index.get(id).size);
        const extra=incoming.reduce((sum,n)=>sum+n,0), both=a.bytes+extra;
        const reads=incoming.reduce((sum,n)=>sum+Math.ceil(n/65536),0);
        badge('目标总量',c.bytes,'目标区域文件大小');
        badge('可复用',c.bytes-extra,'按相同文件路径估算');
        badge('新增读取',extra,'假定当前文件仍驻留');
        badge('缓存预算',budget,'只计编码文件');
        const diff=both>budget?'两区同时驻留超出 '+size(both-budget):'两区同时驻留余量 '+size(budget-both);
        const duration=reads?'，按每帧 '+blocks+' 块至少 '+Math.ceil(reads/blocks)+' 帧':'';
        legend.textContent=diff+' · 新增 '+reads+' 块'+duration+'。未计解码、网络与显存。';
        legend.className=both>budget?'warning':'';
        showLayer({name:base(c.level),level:c.level,pos:[0,0,0]},a.level===c.level);
        for(const item of c.layers){
            showLayer(item,a.layers.some(v=>v.name===item.name && v.level===item.level && v.pos.join()===item.pos.join()));
        }
    }
    update();
}
