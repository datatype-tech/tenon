'use strict';
function tenonTimeline(canvas, select) {
    const context = canvas.getContext('2d');
    const font = '12px system-ui, sans-serif';
    const numeric = TenonTrace.numeric;
    let rows, other, bars, linePoints, key, index, pointer;
    let w, h, ratio, digits, left, width, ceiling, height;
    const x = i => left + (i + .5) * width / rows.length;
    const y = value => 10 + (1 - value / ceiling) * height;
    function line(x1, y1, x2, y2, color) {
        context.beginPath();
        context.strokeStyle = color;
        context.moveTo(x1, y1);
        context.lineTo(x2, y2);
        context.stroke();
    }
    function label(text, px, py, side = 'right') {
        context.textAlign = side;
        context.fillStyle = '#a9aab4';
        context.fillText(text, px, py);
    }
    /** Reduce long recordings by the maximum in each pixel column, retaining
     * short spikes. Missing device timestamps break the line. */
    function reduce(source) {
        const columns = new Map();
        let gap = true;
        source.forEach((row, i) => {
            const value = row?.[key];
            if (!numeric(value)) { gap = true; return; }
            const column = Math.floor(x(i)), prior = columns.get(column);
            if (!prior || prior.value < value) columns.set(column, {i, value, gap:prior?.gap ?? gap});
            gap = false;
        });
        return Array.from(columns.values());
    }
    function measure() {
        if (!rows) return;
        w = canvas.clientWidth;
        h = canvas.clientHeight;
        ratio = window.devicePixelRatio || 1;
        if (w < 70 || h < 60) return;
        canvas.width = Math.round(w * ratio);
        canvas.height = Math.round(h * ratio);
        context.scale(ratio, ratio);
        context.font = font;
        digits = ceiling >= 100 ? 0 : ceiling >= 1 ? 1 : ceiling >= .01 ? 2 : 4;
        left = Math.ceil(context.measureText(ceiling.toFixed(digits)).width) + 10;
        width = Math.max(1, w - left - 12);
        height = h - 36;
        bars = reduce(rows);
        linePoints = other && reduce(other);
        paint();
    }
    function paint() {
        if (!bars || w < 70 || h < 60) return;
        context.clearRect(0, 0, w, h);
        const count = rows.length;
        for (let j=0; j<=4; j++) {
            const n = ceiling * j / 4, top = y(n);
            line(left, top, left+width, top, '#33353d');
            label(n.toFixed(digits), left-9, top+4);
        }
        const steps = Math.min(count-1, Math.max(1, Math.floor(width/95)));
        for (let j=0; j<=steps; ++j) {
            const i = Math.round(j * (count-1) / (steps || 1));
            const id = '#' + rows[i].frame, half = context.measureText(id).width/2;
            label(id, Math.max(left, Math.min(w-half, x(i))), h-5, 'center');
        }
        const bw = Math.min(30, Math.max(1, .72 * width / count));
        context.fillStyle = '#e07c5d';
        for (const p of bars) {
            const v = y(p.value);
            context.fillRect(x(p.i)-bw/2, v, bw, Math.max(1, y(0)-v));
        }
        if (linePoints) {
            context.strokeStyle = '#7ad7d3';
            context.lineWidth = 2;
            context.beginPath();
            for (const p of linePoints) {
                const pt = [x(p.i),y(p.value)];
                if (p.gap) { context.moveTo(...pt); context.lineTo(pt[0]+1,pt[1]); }
                else context.lineTo(...pt);
            }
            context.stroke();
        }
        context.lineWidth = 1;
        line(x(index), 4, x(index), y(0)+1, '#fff4eb');
        const active = rows[index][key];
        if (numeric(active)) {
            context.beginPath();
            context.arc(x(index), y(active), 4, 0, Math.PI*2);
            context.fillStyle = '#fff4eb';
            context.fill();
        }
    }
    function pick(e) {
        if (!rows || !width) return;
        const offset = e.clientX - canvas.getBoundingClientRect().left - left;
        select(Math.floor(offset / width * rows.length));
    }
    canvas.onpointerdown = e => {
        if (!e.isPrimary || e.button !== 0) return;
        canvas.setPointerCapture(e.pointerId);
        pointer = e.pointerId;
        pick(e);
    };
    canvas.onpointermove = e => { if (pointer === e.pointerId) pick(e); };
    canvas.onlostpointercapture = () => { pointer = undefined; };
    canvas.onkeydown = e => {
        if (!rows) return;
        const values = {ArrowLeft:index-1, ArrowRight:index+1, Home:0, End:rows.length-1};
        if (!Object.hasOwn(values, e.key)) return;
        e.preventDefault();
        select(values[e.key]);
    };
    new ResizeObserver(measure).observe(canvas);
    return {
        draw(primary, reference, metric, max, selected) {
            key = metric;
            index = selected;
            ceiling = max > 0 ? max * 1.05 : 1;
            rows = primary;
            other = reference;
            canvas.setAttribute('aria-valuemin','1');
            canvas.setAttribute('aria-valuemax',String(rows.length));
            measure();
        },
        focus(selected, name) {
            index = selected;
            canvas.setAttribute('aria-valuenow', String(index+1));
            canvas.setAttribute('aria-valuetext', name);
            if (ratio !== (window.devicePixelRatio || 1)) measure();
            else paint();
        }
    };
}
