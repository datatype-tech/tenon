'use strict';

function prepareCaptures(labels) {
    document.title='截图对照 · Tenon';
    document.querySelector('h1').textContent='截图对照';
    document.querySelector('aside').setAttribute('aria-label','截图数据');
    Object.assign(labels,{raw:'基准图',filtered:'当前图',noise:'通道差异'});
    $('difference').hidden=false;
    $('distribution').textContent='差值分布';
    $('readout').textContent='原始像素 · RGBA';
    document.querySelector('#values details').hidden=true;
    const marks = [0,64,128,192,255];
    document.querySelectorAll('.ticks span').forEach((el,i)=>el.textContent=marks[i]);
    const help = [
        '拖动分隔线对照同一位置。点击图像选择像素，放大后拖动平移。带像素数据的报告会显示基准图和当前图的原始 RGBA 值。',
        '每个像素取 R、G、B、A 四个通道绝对差的最大值。范围从 0 到 255。没有透明度通道的截图按不透明处理。统计使用原始字节，不随菜单、缩放或显示器色彩设置改变。',
        '差值超过当前容差的像素计入超差总数。滑块可试算不同容差，复位回到生成报告时的标准。镜头缩略图与命令行结论始终使用原始设置。',
        '直方图每格包含四个相邻差值，柱高按计数的平方根缩放。差异图中深色表示接近，橙色表示差异较大。'
    ];
    document.querySelectorAll('#shortcuts p').forEach((p,i)=>{if (help[i]) p.textContent=help[i];});
    $('threshold').oninput=recount;
    $('restore').onclick=()=>{ $('threshold').value=shot.info.tolerance; recount(); };
    $('peak').onclick=()=>{
        const {peak,width,height}=shot.info;
        if (!peak) return;
        const [x,y]=peak;
        zoom=4;
        px=.5-zoom*(x+.5)/width;
        py=.5-zoom*(y+.5)/height;
        divide(26);
        point(x,y,true);
    };
}

function recount() {
    const {width,height,limit,tolerance}=shot.info;
    const value=Number($('threshold').value);
    const n=shot.stats.bins.slice(value+1).reduce((a,b)=>a+b,0);
    const ratio=n/(width*height);
    $('delta').textContent=String(value);
    $('amount').textContent=n.toLocaleString();
    $('ratio').textContent=ratio && ratio<.0001 ? '<0.01%' : (ratio*100).toFixed(2)+'%';
    const state=limit===null ? '仅对照' : n>limit ? '超出上限' : '通过';
    $('verdict').textContent=(value!==tolerance ? '试算 · ' : '')+state;
    $('difference').classList.toggle('over',limit!==null && n>limit);
    $('gate').textContent=limit===null ? '共 '+(width*height).toLocaleString()+' px' : '上限 '+limit.toLocaleString()+' px';
    $('restore').disabled=value===tolerance;
}

function captureStats(info) {
    $('meta').textContent=info.width+' × '+info.height+'  ·  RGBA8';
    $('median').textContent='最大 '+info.maximum+'  ·  平均 '+fixed(info.mean)+'  ·  相同 '+
        info.equal.toLocaleString()+' px';
    $('threshold').value=info.tolerance;
    $('threshold').setAttribute('aria-describedby','amount verdict');
    $('peak').disabled=!info.peak;
    $('peak').title=info.peak ? 'X '+info.peak[0]+'  Y '+info.peak[1] : '';
    recount();
}

function readCapture(data,start) {
    const base=[], now=[], error=[];
    for (let c=0;c<4;c++) {
        base.push(data.getUint8(start+c));
        now.push(data.getUint8(start+4+c));
        error.push(Math.abs(base[c]-now[c]));
    }
    $('rgb').replaceChildren();
    $('core').replaceChildren();
    cell($('core'),'基准图',base.join(' / '));
    cell($('core'),'当前图',now.join(' / '));
    cell($('core'),'绝对差',error.join(' / '));
    cell($('core'),'最大差值',Math.max(...error));
}
