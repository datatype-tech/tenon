'use strict';

const $ = id => document.getElementById(id);
const records = JSON.parse($('data').textContent);
$('data').remove();
const shots = records.shots;
const cache = new Map();
let shot, request = 0;
const fixed = value => {
    if (value === 0) return '0';
    if (Math.abs(value) >= 1000 || Math.abs(value) < .0001) return value.toExponential(2);
    return String(Number(value.toPrecision(5)));
};

async function inflate(encoded, floats) {
    let bytes;
    if (Uint8Array.fromBase64) bytes = Uint8Array.fromBase64(encoded);
    else {
        const raw = atob(encoded);
        bytes = new Uint8Array(raw.length);
        for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    }
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'));
    const buffer = await new Response(stream).arrayBuffer();
    if (buffer.byteLength !== floats * 4) throw new Error('Invalid film band');
    return new DataView(buffer);
}

function cell(parent, key, value) {
    const label = document.createElement('dt'), reading = document.createElement('dd');
    label.textContent = key; reading.textContent = value;
    parent.append(label, reading);
}

function resetProbe() {
    request++;
    cache.clear();
    $('values').hidden = !shot.pixels.length;
    for (const id of ['core', 'rgb', 'extra']) $(id).replaceChildren();
}

async function probe(x, y) {
    const token = ++request;
    $('coords').textContent = 'X ' + x + '   Y ' + y;
    if (!shot.pixels.length) return;
    const { width, height } = shot.info;
    const band = Math.floor(y / records.band);
    const stride = width * (shot.capture ? 2 : records.planes.length);
    const rows = Math.min(height - band * records.band, records.band);
    const start = (y % records.band) * stride + x;
    $('position').textContent = x + ', ' + y;
    let data;
    try {
        if (!cache.has(band)) {
            if (cache.size >= 3) cache.delete(cache.keys().next().value);
            cache.set(band, inflate(shot.pixels[band], stride * rows));
        }
        data = await cache.get(band);
    } catch {
        if (token === request) $('rgb').textContent = '此浏览器无法解压像素数据';
        return;
    }
    if (token !== request) return;
    if (shot.capture) return readCapture(data, 8 * ((y % records.band) * width + x));
    const p = {};
    records.planes.forEach((name, k) => { p[name] = data.getFloat32((start + k * width) * 4, true); });
    $('rgb').replaceChildren();
    for (const channel of ['R', 'G', 'B']) {
        const reading = document.createElement('output'), label = document.createElement('b');
        label.textContent = channel;
        reading.title = String(p[channel]);
        reading.append(label, fixed(p[channel]));
        $('rgb').append(reading);
    }
    $('core').replaceChildren();
    cell($('core'), '深度', fixed(p.Z));
    cell($('core'), '亮度均值方差', shot.count > 1 ? fixed(p.variance) : '单采样');
    cell($('core'), '对象编号', String(p.id));
    const names = {
        'albedo.R': '反照率 R', 'albedo.G': '反照率 G', 'albedo.B': '反照率 B',
        'normal.X': '法线 X', 'normal.Y': '法线 Y', 'normal.Z': '法线 Z',
        'motion.X': '运动 X', 'motion.Y': '运动 Y', 'previousZ': '前帧深度',
        'roughness': '粗糙度', 'specularDistance': '反射距离'
    };
    $('extra').replaceChildren();
    for (const [key, name] of Object.entries(names)) cell($('extra'), name, fixed(p[key]));
}
