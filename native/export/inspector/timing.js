function timeline() {
    const stages={
        pose:['更新','#8292bd'],submit:['提交','#c597ca'],trace:['追踪','#da7e61'],
        gi:['间接光','#efbe71'],water:['水面','#71cbbc'],atmosphere:['大气','#639ac9'],
        weather:['天气','#b1cae7'],lens:['镜头','#a996ff'],grade:['调色','#df98a8'],resolve:['重建','#67bf83']
    };
    const rows=[];
    for(const [frame,name,us] of JSON.parse($('timings').textContent)) {
        if(!rows.length || rows.at(-1).frame!==frame) rows.push({frame,total:0});
        const row=rows.at(-1);
        row.total+=us;
        row[name]=(row[name]||0)+us;
    }
    if(!rows.length) {
        document.querySelector('.timeline').hidden=true;
        return;
    }
    const plot=$('chart'), ctx=plot.getContext('2d');
    const peak=rows.reduce((a,b)=>a.total>b.total?a:b);
    const mean=rows.reduce((sum,r)=>sum+r.total,0)/rows.length;
    const ordered=rows.map(r=>r.total).sort((a,b)=>a-b);
    const ms=us=>(us/1000).toFixed(2)+' ms';
    $('stats').textContent=`${rows.length} 帧   ·   平均 ${ms(mean)}   ·   P95 ${ms(ordered[Math.ceil(.95*rows.length)-1])}`;
    let at=rows.length-1;
    plot.setAttribute('aria-valuemin',0);
    plot.setAttribute('aria-valuemax',at);
    plot.title='点选或用左右方向键查看该帧耗时。场景和图像保留最后一帧。';
    function draw() {
        const scale=window.devicePixelRatio||1;
        const w=plot.clientWidth,h=plot.clientHeight;
        if(!w || !h) return;
        plot.width=w*scale; plot.height=h*scale;
        ctx.scale(scale,scale);
        /** When many frames share one screen column, draw its slowest frame. */
        const bins=Math.max(1,Math.min(w,rows.length)), dx=w/bins;
        for(let col=0;col<bins;col++) {
            const start=Math.floor(col*rows.length/bins), end=Math.floor((col+1)*rows.length/bins);
            let row=rows[start];
            for(let j=start+1;j<end;j++) if(rows[j].total>row.total) row=rows[j];
            const current=at>=start && at<end;
            const bw=Math.max(1,dx-Math.min(3,dx*.14));
            let y=h;
            ctx.globalAlpha=current?1:.7;
            for(const name of Object.keys(stages)) {
                const dh=(row[name]||0)*(h-4)/Math.max(1,peak.total);
                ctx.fillStyle=stages[name][1];
                ctx.fillRect(col*dx,y-dh,bw,dh);
                y-=dh;
            }
            if(current) {
                ctx.fillStyle='#c2ffea';
                ctx.fillRect(col*dx,0,Math.max(bw,2),2);
            }
        }
    }
    function show(n) {
        at=Math.max(0,Math.min(n,rows.length-1));
        const row=rows[at];
        plot.setAttribute('aria-valuenow',at);
        plot.setAttribute('aria-valuetext',ms(row.total));
        $('frame-index').textContent=`#${row.frame}  ·  ${ms(row.total)}`;
        $('legend').replaceChildren();
        for(const [name,[label,color]] of Object.entries(stages)) {
            const item=document.createElement('span'), dot=document.createElement('i');
            dot.style.background=color;
            const value=document.createElement('strong');
            value.textContent=ms(row[name]||0);
            item.append(dot,label,value);
            $('legend').append(item);
        }
        draw();
    }
    const point=e=>show(Math.floor((e.clientX-plot.getBoundingClientRect().left)/plot.clientWidth*rows.length));
    plot.addEventListener('pointerdown',e=>{plot.setPointerCapture(e.pointerId);point(e);});
    plot.addEventListener('pointermove',e=>{if(plot.hasPointerCapture(e.pointerId))point(e);});
    plot.addEventListener('keydown',e=>{
        if(e.key==='ArrowRight'||e.key==='ArrowLeft') {
            e.preventDefault();show(at+(e.key==='ArrowRight'?1:-1));
        }
    });
    $('worst').onclick=()=>show(rows.indexOf(peak));
    $('end').onclick=()=>show(rows.length-1);
    new ResizeObserver(draw).observe(plot);
    show(at);
}
