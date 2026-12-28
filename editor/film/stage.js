const stage = $('stage');
const divider = $('split');
let split = 50, zoom = 1, px = 0, py = 0, selected = null, drag = null;
const bound = (v, low = 0, high = 1) => Math.max(low, Math.min(high, v));

function divide(value) {
    split = bound(value, 0, 100);
    stage.style.setProperty('--split', split + '%');
    divider.setAttribute('aria-valuenow', String(Math.round(split)));
}

function transform() {
    px = bound(px, 1-zoom, 0); py = bound(py, 1-zoom, 0);
    const shift = 'translate(' + (100*px) + '%, ' + (100*py) + '%) scale(' + zoom + ')';
    $('a').style.transform = $('b').style.transform = shift;
    $('reset').textContent = zoom + '×';
    $('less').disabled = zoom === 1;
    $('more').disabled = zoom === 8;
    stage.classList.toggle('enlarged', zoom > 1);
    $('pin').hidden = !selected;
    if (selected) {
        $('pin').style.left = 100 * (selected.u * zoom + px) + '%';
        $('pin').style.top = 100 * (selected.v * zoom + py) + '%';
    }
}

function magnify(next, u = .5, v = .5) {
    next = bound(next, 1, 8);
    px = u - (u - px) / zoom * next;
    py = v - (v - py) / zoom * next;
    zoom = next;
    transform();
}

function scaleAtSelection(factor) {
    const x = selected ? selected.u * zoom + px : .5;
    const y = selected ? selected.v * zoom + py : .5;
    if (x >= 0 && x <= 1 && y >= 0 && y <= 1) magnify(zoom * factor, x, y);
    else magnify(zoom * factor);
}

function point(x, y, pin) {
    const {width:w, height:h} = shot.info;
    x = bound(x, 0, w-1); y = bound(y, 0, h-1);
    if (pin) {
        selected = {u:(x+.5)/w, v:(y+.5)/h, x, y};
        const u = selected.u*zoom+px, v = selected.v*zoom+py;
        if (u < 0 || u > 1) px += .5-u;
        if (v < 0 || v > 1) py += .5-v;
        transform();
    }
    probe(x,y);
}

function resetShot() {
    selected = drag = null;
    stage.classList.remove('dragging');
    stage.style.setProperty('--aspect', String(shot.info.width / shot.info.height));
    px = py = 0; zoom = 1; divide(50);
    transform(); resetProbe();
    point(Math.floor(shot.info.width/2), Math.floor(shot.info.height/2), false);
}

function where(e) {
    const rect = stage.getBoundingClientRect();
    return [(e.clientX-rect.left)/rect.width, (e.clientY-rect.top)/rect.height];
}

function locate(u, v, pin) {
    point(Math.floor((u-px)/zoom*shot.info.width), Math.floor((v-py)/zoom*shot.info.height), pin);
}

stage.onpointerdown = e => {
    if (drag || e.button !== 0) return;
    const [u,v] = where(e);
    const sliding = divider.contains(e.target);
    stage.setPointerCapture(e.pointerId);
    drag = {id:e.pointerId, u, v, px, py, sliding, moved:false};
    stage.classList.toggle('dragging', !sliding && zoom > 1);
    if (sliding) divide(u*100);
};
stage.onpointermove = e => {
    const [u,v] = where(e);
    if (!drag) {
        if (!selected && e.pointerType === 'mouse') locate(u,v,false);
        return;
    }
    if (drag.id !== e.pointerId) return;
    if (drag.sliding) divide(u*100);
    else if (zoom > 1) {
        if (Math.abs(u-drag.u)+Math.abs(v-drag.v) > .007) drag.moved = true;
        if (drag.moved) {
            px = drag.px + u - drag.u; py = drag.py + v - drag.v;
            transform();
        }
    }
};
stage.onpointerup = e => {
    if (drag?.id !== e.pointerId) return;
    const [u,v] = where(e);
    if (drag.sliding) divide(u*100);
    else if (!drag.moved) {
        selected = null;
        locate(u,v,true);
    }
};
stage.onlostpointercapture = stage.onpointercancel = e => {
    if (drag?.id === e.pointerId) { drag = null; stage.classList.remove('dragging'); }
};

stage.onkeydown = e => {
    const {key} = e;
    if (key === 'Escape') { selected = null; transform(); return; }
    if (!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(key)) return;
    e.preventDefault(); e.stopPropagation();
    const dx = (key === 'ArrowRight') - (key === 'ArrowLeft');
    const dy = (key === 'ArrowDown') - (key === 'ArrowUp');
    if (e.target === divider) {
        divide(key === 'Home' ? 0 : key === 'End' ? 100 : split + (dx-dy)*(e.shiftKey ? 1 : 5));
    } else {
        const x = selected?.x ?? Math.floor(shot.info.width/2);
        const y = selected?.y ?? Math.floor(shot.info.height/2);
        point(x+dx,y+dy,true);
    }
};
$('more').onclick = () => scaleAtSelection(2);
$('less').onclick = () => scaleAtSelection(.5);
$('reset').onclick = () => { selected = null; magnify(1); };
$('expand').hidden = !document.fullscreenEnabled;
$('expand').onclick = async () => {
    try {
        if (document.fullscreenElement) await document.exitFullscreen();
        else await $('work').requestFullscreen();
    } catch { $('guide').textContent = '浏览器未允许全屏'; }
};
