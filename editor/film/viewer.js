const labels = {
    previous:'旧版对照',raw:'原始采样',filtered:'方差降噪',reference:'参考原片',
    noise:'采样误差',depth:'深度',normal:'法线',albedo:'反照率',
    roughness:'粗糙度',motion:'运动向量',id:'对象编号',specular_distance:'反射距离'
};
if (shots[0].capture) prepareCaptures(labels);
const url = image => 'data:image/png;base64,' + image;
const options = (select, preferred, fallback) => {
    const list = document.createDocumentFragment();
    for (const [value, title] of Object.entries(labels)) {
        if (shot.images[value]) list.append(new Option(title, value));
    }
    select.replaceChildren(list);
    select.value = shot.images[preferred] ? preferred : fallback;
};

function showLayers() {
    const left = $('left').value, right = $('right').value;
    $('a').src = url(shot.images[left]);
    $('b').src = $('download').href = url(shot.images[right]);
    $('a').alt = labels[left];
    $('b').alt = labels[right];
    $('download').download = 'Tenon-' + (shots.indexOf(shot)+1) + '-' + right + '.png';
    $('heat').textContent = right === 'noise' ? (shot.capture ? '返回当前图' : '返回降噪图')
        : (shot.capture ? '查看差异图' : '查看分布图');
    $('guide').textContent = '拖动分隔线对照画面' + (shot.pixels.length ? ' · 点击选点' : '');
}

function histogram(bins) {
    $('sampling').hidden = !bins;
    if (!bins) return;
    const total = shot.info.width*shot.info.height;
    const buckets = Array.from({length:64}, (_,i) =>
        bins.slice(i*4,i*4+4).reduce((a,b) => a+b,0));
    const top = Math.max(...buckets);
    const colors = records.ramp;
    $('bins').replaceChildren();
    let accumulated = 0;
    const median = bins.findIndex(n => (accumulated += n) >= total*.5);
    const upper = bins.slice(128).reduce((a,b) => a+b,0) * 100 / total;
    $('median').textContent = '中位数 ' + (median*100/255).toFixed(1) + '%   ·   高于 50% 的像素占 ' + upper.toFixed(1) + '%';
    buckets.forEach((count,i) => {
        const bar = document.createElement('i');
        const p = i*(colors.length-1)/63, k = Math.min(colors.length-2, Math.floor(p));
        const rgb = colors[k].map((a,j) => Math.round(a+(p-k)*(colors[k+1][j]-a)));
        bar.style.background = 'rgb(' + rgb.join(',') + ')';
        bar.style.height = Math.sqrt(count/top)*100 + '%';
        const range = shot.capture ? (i*4) + ' – ' + (i*4+3) :
            (i*100/64).toFixed(1) + '% – ' + ((i+1)*100/64).toFixed(1) + '%';
        bar.title = range + ' · ' + count + ' 像素';
        $('bins').append(bar);
    });
}

function statistics() {
    const info = shot.info, stats = shot.stats;
    $('title').textContent = shot.label;
    $('meta').textContent = info.width + ' × ' + info.height + '  ·  ' + shot.count +
        ' spp  ·  ' + info.bounces + ' 次反弹';
    $('compare').hidden = !shot.target;
    if (shot.target) {
        const base = Math.max(stats.raw, stats.filtered, 1e-15);
        $('target').textContent = '参考 ' + shot.target + ' spp';
        $('raw-error').textContent = fixed(stats.raw);
        $('error').textContent = fixed(stats.filtered);
        $('raw-bar').style.width = stats.raw*100/base + '%';
        $('bar').style.width = stats.filtered*100/base + '%';
        $('warning').hidden = !stats.mismatch;
        $('warning').textContent = stats.mismatch.toLocaleString() + ' 个像素的深度或编号未对齐，请先检查机位与场景。';
        const diff = stats.raw ? 100*(stats.filtered/stats.raw-1) : null;
        $('change').hidden = Boolean(stats.mismatch) || diff === null;
        $('change').classList.toggle('higher', diff > 0);
        $('change').textContent = diff === null ? '' : (diff > 0 ? '+' : '') + diff.toFixed(1) + '%';
    }
    histogram(stats.bins);
    if (shot.capture) captureStats(info);
}

function choose(index) {
    const old = shot;
    shot = shots[(index+shots.length)%shots.length];
    options($('left'), old && $('left').value, 'raw');
    options($('right'), old && $('right').value, 'filtered');
    if ($('left').value === $('right').value) $('right').value = $('left').value === 'raw' ? 'filtered' : 'raw';
    showLayers();
    resetShot();
    statistics();
    $('counter').textContent = (shots.indexOf(shot)+1) + ' / ' + shots.length;
    focusShot(old);
}

function focusShot(previous) {
    for (const [i,btn] of [...$('shots').children].entries()) {
        const active = shots[i] === shot;
        btn.setAttribute('aria-pressed', String(active));
        if (previous && active) {
            const rect = btn.getBoundingClientRect(), rail = $('shots').getBoundingClientRect();
            if (rect.left<rail.left) $('shots').scrollLeft -= rail.left-rect.left;
            if (rect.right>rail.right) $('shots').scrollLeft += rect.right-rail.right;
        }
    }
}

for (const [i, item] of shots.entries()) {
    const button = document.createElement('button');
    const image = document.createElement('img'), name = document.createElement('span');
    const samples = document.createElement('small');
    image.alt = ''; image.src = url(item.images.filtered);
    samples.textContent = item.capture ? item.info.changed.toLocaleString()+' px' : item.count + ' spp';
    name.append(samples, item.label);
    button.append(image, name);
    button.onclick = () => choose(i);
    $('shots').append(button);
}
document.querySelector('.rail').hidden = shots.length === 1;
$('left').onchange = $('right').onchange = showLayers;
$('swap').onclick = () => {
    const left = $('left').value;
    $('left').value = $('right').value; $('right').value = left;
    showLayers();
};
$('heat').onclick = () => {
    $('right').value = $('right').value === 'noise' ? 'filtered' : 'noise';
    showLayers(); divide(18);
};
$('back').onclick = () => choose(shots.indexOf(shot)-1);
$('next').onclick = () => choose(shots.indexOf(shot)+1);
$('help').onclick = () => $('shortcuts').showModal();
$('close').onclick = () => $('shortcuts').close();
document.onkeydown = e => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || $('shortcuts').open || e.ctrlKey || e.metaKey || e.altKey) return;
    const key = e.key.toLowerCase();
    const action = {x:'swap',0:'reset','-':'less','+':'more','=':'more',f:'expand',arrowleft:'back',arrowright:'next'}[key];
    if (action && !$(action).hidden) { e.preventDefault(); $(action).click(); }
};
window.addEventListener('resize', () => focusShot(shot));
choose(0);
