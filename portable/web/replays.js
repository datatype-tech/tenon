export function duration(text) {
    const lines = text.replace(/\r?\n$/, '').split(/\r?\n/);
    const header = lines.shift();
    if (!/^TENON (?:1 60|2 60 INTRO|[345] 60(?: INTRO)?)$/.test(header)) throw new Error();
    const extended = /^TENON [345] /.test(header);
    const dual = header.startsWith('TENON 5 ');
    if (dual && lines[0]==='-') lines.shift();
    else if (dual || header.startsWith('TENON 4 ')) {
        const data = lines.shift();
        if (!data || data.length > 512) throw new Error();
        const state = JSON.parse(data);
        if (Object.keys(state).length !== 6 || !Number.isInteger(state.volume) ||
            state.volume < 0 || state.volume > 10 || typeof state.shake !== 'boolean' ||
            typeof state.chinese !== 'boolean' || !Number.isInteger(state.climate) ||
            state.climate < 0 || state.climate > 8 || typeof state.wind !== 'number' ||
            !(state.wind === -1 || (state.wind >= 0 && state.wind <= 85)) ||
            !['auto','clear','sunset','cloudy','rain','storm','snow','fog','off'].includes(state.style))
            throw new Error();
    }
    let ticks = 0n;
    for (const line of lines) {
        let run = line;
        if (dual) {
            const pair = /^(\d{1,17}) (\d{1,5})$/.exec(line);
            if (!pair || Number(pair[2])>=65025) throw new Error();
            run=pair[1];
        } else if (!/^\d{1,17}$/.test(line) || (!extended && line.length>15)) throw new Error();
        const count = BigInt(run) / (extended ? 256n : 1n) / 16646400n;
        ticks += count;
        if (!count || ticks>21600000n) throw new Error();
    }
    if (!ticks) throw new Error();
    return Number(ticks);
}

export function library(files, english, canvas) {
    const el = name => document.getElementById(name);
    const toggle = el('tapes'), panel = el('library'), toast = document.querySelector('#tenon-toast');
    const pick = (zh, en) => english ? en : zh;
    let clear;
    function show(text) {
        clearTimeout(clear);
        toast.hidden = false;
        toast.textContent = text;
        clear = setTimeout(() => { toast.hidden = true; }, 2600);
    }
    const seek = el('seek');
    function clock(k) {
        const seconds = Math.floor(k / 60);
        return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0') + '.' +
            String(Math.floor((k % 60)*100 / 60)).padStart(2, '0');
    }
    seek.oninput = () => {
        const text = clock(+seek.value) + ' / ' + clock(+seek.max);
        el('clock').textContent = text;
        seek.setAttribute('aria-valuetext', text);
    };
    function open(on) {
        toggle.setAttribute('aria-expanded', String(on));
        panel.hidden = !on;
        if (!on) return;
        const tape = files.replay();
        let ticks = 0;
        try { if (tape) ticks = duration(tape); } catch {}
        el('play').disabled = !ticks;
        el('export').disabled = !tape;
        el('takeover').hidden = !ticks;
        if (ticks) {
            seek.max = ticks;
            seek.value = ticks;
            seek.oninput();
        }
    }
    function launch(mode) {
        const url = new URL(location.href);
        for (const key of ['settings','replay','resume','resume-tick','intro','demo','record','ticks','stride','audio'])
            url.searchParams.delete(key);
        if (mode) url.searchParams.set(mode,'1');
        if (mode === 'resume') url.searchParams.set('resume-tick', seek.value);
        location.assign(url);
    }
    toggle.onclick = () => open(panel.hidden);
    document.addEventListener('pointerdown', e => {
        if (!panel.contains(e.target) && !toggle.contains(e.target)) open(false);
    });
    document.addEventListener('keydown', e => {
        if (e.code === 'Escape' && !panel.hidden) {
            e.stopImmediatePropagation();
            open(false);
            canvas.focus();
        }
    }, true);
    el('play').onclick = () => launch('replay');
    el('continue').onclick = () => launch('resume');
    el('fresh').onclick = () => launch('');
    el('export').onclick = () => {
        const url = URL.createObjectURL(new Blob([files.replay()], {type:'text/plain'}));
        const a = document.createElement('a');
        a.download = 'tenon-replay.tnr';
        a.href = url;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
        open(false);
    };
    const file = el('file');
    el('import').onclick = () => file.click();
    file.onchange = async () => {
        const item = file.files[0];
        if (!item) return;
        try {
            if (item.size > 8*1024*1024) throw new Error();
            const text = await item.text();
            duration(text);
            files.replace(text);
            launch('replay');
        } catch {
            show(pick('无法读取回放，已保留原记录','Import failed. Previous replay preserved.'));
        }
        file.value = '';
    };
    if (english) {
        el('wave').textContent = 'Download .wav';
        el('seek-title').textContent = 'Take control';
        const labels = ['Save current replay','Play last replay','Continue from here','Export .tnr','Import .tnr','Start over'];
        panel.querySelectorAll('button').forEach((btn, i) => { btn.textContent = labels[i]; });
    }
    return {
        start(replay) { el('save').disabled = replay; },
        notice(saved) {
            open(false);
            show(saved ? pick('回放已保存在此浏览器','Replay saved in this browser')
                       : pick('本地存储不可用或已满','Browser storage is unavailable or full'));
        },
        end(interactive) {
            el('save').disabled = true;
            if (interactive || !el('wave').hidden) open(true);
        }
    };
}
