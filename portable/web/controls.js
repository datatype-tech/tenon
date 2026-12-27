import {gamepads} from './gamepad.js';
const keys = {
    ArrowLeft: 1, KeyA: 1, ArrowRight: 2, KeyD: 2, ArrowUp: 4 | 2097152, KeyW: 16,
    ArrowDown: 8, KeyI: 524288, KeyS: 1048576, Space: 16, KeyJ: 32, KeyK: 64, ShiftLeft: 64, KeyL: 128,
    Enter: 256, NumpadEnter: 256, KeyP: 512, KeyR: 1024, KeyM: 2048, Escape: 4096|131072, Backspace: 4096,
    Tab: 8192, F2: 16384,
};

export function controls(canvas, enableAudio) {
    let held = 0, edge = 0, x = -1, y = -1, pointer = null;
    const devices = new Map(), pads = gamepads();
    const orbit = () => canvas.dataset.orbit === '1';
    const sources = ['keyboard','touch','mouse','playstation','gamepad'];
    let source = window.matchMedia('(pointer:coarse)').matches ? 1 : 0;
    const queue = [];
    let analog = {move:0,aim:0};
    let originX = -1, originY = -1, wheel = 0, leave = false;
    const point = e => { source = e.pointerType==='touch' ? 1 : 2; };
    const camera = {KeyW:524288,ArrowUp:4|524288,ArrowDown:8|1048576};
    function put(id, mask) {
        if (mask) devices.set(id, mask);
        else devices.delete(id);
        let state = 0;
        for (const value of devices.values()) state |= value;
        edge |= state & ~held;
        held = state;
    }
    window.addEventListener('pointerdown', enableAudio, {passive: true});
    window.addEventListener('keydown', event => {
        if (document.querySelector('#tenon-input:not([hidden])')) return;
        if (event.altKey || event.ctrlKey || event.metaKey) return;
        enableAudio();
        if (event.target.closest?.('input,select,textarea,[contenteditable]')) return;
        if (event.code === 'F11' || event.target.closest?.('#library,#display,#inspector,#studio')) return;
        if (event.target.closest?.('button,a') && ['Space', 'Enter', 'Tab'].includes(event.code)) return;
        if (keys[event.code] && (event.code !== 'Tab' || document.activeElement === canvas)) {
            event.preventDefault();
            beforePress();
            source = 0;
            put(event.code, (orbit() && camera[event.code]) || keys[event.code]);
        }
    });
    canvas.addEventListener('focus', () => {
        document.querySelector('#tenon-input:not([hidden])')?.focus({preventScroll:true});
    });
    window.addEventListener('keyup', event => put(event.code, 0));
    function clear() {
        devices.clear();
        queue.length = 0;
        held = 0;
        edge = pointer === null ? 0 : 65536;
        x = y = -1;
        pointer = null;
        wheel = 0;
        pads(null);
        for (const btn of document.querySelectorAll('#tenon-player .pressed')) btn.classList.remove('pressed');
    }
    window.addEventListener('blur', clear);
    document.addEventListener('visibilitychange', () => { if (document.hidden) clear(); });
    canvas.addEventListener('wheel', event => {
        if (!orbit() || event.ctrlKey || !event.deltaY) return;
        event.preventDefault();
        source = 2;
        wheel = Math.max(-4,Math.min(4,wheel-Math.sign(event.deltaY)));
    },{passive:false});

    const locate = event => {
        leave = false;
        const rect = canvas.getBoundingClientRect();
        x = Math.floor((event.clientX - rect.left) * canvas.width / rect.width);
        y = Math.floor((event.clientY - rect.top) * canvas.height / rect.height);
    };
    canvas.addEventListener('pointermove', e => {
        if (edge & 65536) store();
        if (e.pointerId === pointer || pointer === null) locate(e);
    });
    canvas.addEventListener('contextmenu', event => event.preventDefault());
    canvas.addEventListener('pointerdown', event => {
        if (pointer !== null || ![0,2].includes(event.button)) return;
        beforePress();
        point(event);
        pointer = event.pointerId;
        canvas.setPointerCapture(pointer);
        const writing = document.querySelector('#tenon-input:not([hidden])');
        if (writing) event.preventDefault();
        (writing || canvas).focus({preventScroll: true});
        locate(event);
        if (!event.button) {
            edge |= 32768;
            originX = x;
            originY = y;
        }
        put('mouse', event.button ? 128 : 32);
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
        canvas.addEventListener(type, event => {
            if (event.pointerId !== pointer) return;
            if (type === 'pointerup') locate(event);
            else x = y = -1;
            pointer = null;
            if (devices.get('mouse') === 32) edge |= 65536;
            put('mouse', 0);
        });
    }
    canvas.addEventListener('pointerleave', () => {
        if (pointer !== null) return;
        // Touch sends pointerleave immediately after pointerup. Keep the
        // release coordinates for one poll so taps reach the game and menu.
        if (edge & 65536) leave = true;
        else x = y = -1;
    });
    function attach(button) {
        button.addEventListener('pointerdown', event => {
            event.preventDefault();
            beforePress();
            point(event);
            button.setPointerCapture(event.pointerId);
            button.classList.add('pressed');
            put(event.pointerId, +button.dataset.key);
        });
        for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
            button.addEventListener(type, event => {
                button.classList.remove('pressed');
                put(event.pointerId, 0);
            });
        }
        button.addEventListener('click', event => {
            if (event.detail === 0) edge |= +button.dataset.key;
            canvas.focus({preventScroll: true});
        });
    }
    for (const button of document.querySelectorAll('#tenon-player button[data-key]')) attach(button);
    const full = document.querySelector('#fullscreen');
    // Some embedded and mobile browsers deny fullscreen even during a
    // user gesture. Keep the player usable at the full viewport size.
    const root = document.documentElement;
    const theater = () => root.classList.contains('tenon-full');
    function fit(enabled) {
        root.classList.toggle('tenon-full',enabled);
        document.dispatchEvent(new Event('tenonviewchange'));
    }
    full.onclick = async () => {
        if (theater()) fit(false);
        else if (document.fullscreenElement) await document.exitFullscreen().catch(()=>{});
        else if (!document.fullscreenEnabled) fit(true);
        else try { await root.requestFullscreen(); } catch { fit(true); }
        canvas.focus({preventScroll: true});
    };
    window.addEventListener('keydown', e => {
        if (theater() && e.code==='Escape' && !document.getElementById('studio').open &&
            document.getElementById('display').hidden && document.getElementById('library').hidden) {
            e.preventDefault();
            e.stopImmediatePropagation();
            fit(false);
        }
    },true);
    const poll = () => {
        let list;
        if (document.hasFocus() && !document.hidden && !document.querySelector('#tenon-input:not([hidden])')) {
            try { list = navigator.getGamepads?.(); } catch { /* Embedded with Gamepad disabled. */ }
        }
        const pad = pads(list, orbit());
        if (pad.active) source = pad.device;
        else if (source>=3 && !Array.from(list || []).some(p => p && p.connected !== false)) source = 0;
        put('gamepad',pad.mask);
        analog = pad;
    };
    function read() {
        const state = [held,edge,x,y,analog.move,analog.aim,source,wheel,originX,originY];
        if (leave) x = y = -1;
        wheel = edge = 0;
        return state;
    }
    function store() {
        if (!edge && !wheel) return;
        if (queue.length===64) queue.shift();
        queue.push(read());
    }
    // A complete tap has its own coordinates. Preserve it before another
    // press can overwrite the position between consecutive input polls.
    function beforePress() {
        if (!held || (edge & 65536)) store();
    }
    function keep() { poll(); store(); }
    function sample(memory,ptr,skip) {
        poll();
        const state = queue.shift() || read();
        canvas.dataset.input = sources[state[6]];
        const target = new Int32Array(memory.buffer,ptr,11);
        target.set(state);
        target[10] = +skip;
    }
    return {sample,attach,keep};
}
