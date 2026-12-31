import {feedback, gamepads, inputMap} from './gamepad.js';
import {dualControls} from './dual.js';
const keys = {
    ArrowLeft: 1, KeyA: 1, ArrowRight: 2, KeyD: 2, ArrowUp: 4 | 2097152, KeyW: 16,
    ArrowDown: 8, KeyI: 524288, KeyS: 1048576, Space: 16, KeyJ: 32, KeyK: 64, ShiftLeft: 64, KeyL: 128,
    Enter: 256, NumpadEnter: 256, KeyP: 512, KeyR: 1024, KeyM: 2048, Escape: 4096|131072, Backspace: 4096,
    Tab: 8192, F2: 16384,
};

export function controls(canvas, enableAudio, enabled = true) {
    let held = 0, edge = 0, x = -1, y = -1, pointer = null;
    const profile = inputMap();
    const {route,rumble} = feedback(enabled);
    const devices = new Map(), pads = gamepads(profile.pad, route);
    let primary = false;
    const dual = dualControls(canvas,profile);
    const orbit = () => dual.enabled() ? 2 : canvas.dataset.orbit==='1';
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
        if (dual.lock() && event.code==='Escape') return;
        if (dual.key(event,true)) { event.preventDefault(); source=0; return; }
        const mask = profile.keys.get(event.code) ?? ((orbit() && camera[event.code]) || keys[event.code]);
        if (mask && (event.code !== 'Tab' || document.activeElement === canvas)) {
            event.preventDefault();
            beforePress();
            source = 0;
            put(event.code, event.code === 'Tab' && event.shiftKey ? mask | (1 << 28) : mask);
        }
    });
    canvas.addEventListener('focus', () => {
        document.querySelector('#tenon-input:not([hidden])')?.focus({preventScroll:true});
    });
    window.addEventListener('keyup', e => { dual.key(e,false); put(e.code,0); });
    function clear() {
        dual.clear();
        devices.clear();
        queue.length = 0;
        held = 0;
        edge = pointer === null || !primary ? 0 : 65536;
        x = y = -1;
        pointer = null;
        wheel = 0;
        pads(null);
        for (const btn of document.querySelectorAll('#tenon-player .pressed')) btn.classList.remove('pressed');
    }
    canvas.addEventListener('tenonmenu',clear);
    window.addEventListener('blur', clear);
    window.addEventListener('pagehide',clear);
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
        if (dual.motion(e)) return;
        if (edge & 65536) store();
        if (e.pointerId === pointer || pointer === null) locate(e);
    });
    canvas.addEventListener('contextmenu', event => event.preventDefault());
    canvas.addEventListener('pointerdown', event => {
        if (dual.down(event)) { point(event); return; }
        if (pointer !== null || ![0,2].includes(event.button)) return;
        beforePress();
        point(event);
        pointer = event.pointerId;
        if (!dual.lock()) canvas.setPointerCapture(pointer);
        const writing = document.querySelector('#tenon-input:not([hidden])');
        if (writing) event.preventDefault();
        (writing || canvas).focus({preventScroll: true});
        locate(event);
        if (!event.button) {
            edge |= 32768;
            originX = x;
            originY = y;
        }
        primary = !event.button;
        const drag=dual.enabled() && event.pointerType==='touch';
        put('mouse', primary ? (drag ? 0 : 32) : (profile.keys.get('MouseRight') ?? 128));
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
        canvas.addEventListener(type, event => {
            if (dual.up(event) || event.pointerId !== pointer) return;
            if (type === 'pointerup') locate(event);
            else x = y = -1;
            pointer = null;
            if (primary) edge |= 65536;
            put('mouse', 0);
        });
    }
    canvas.addEventListener('pointerleave', () => {
        if (pointer !== null) return;
        /** Touch sends pointerleave immediately after pointerup. Keep the
         * release coordinates for one poll so taps reach the game and menu. */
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
    const poll = () => {
        let list;
        if (document.hasFocus() && !document.hidden && !document.querySelector('#tenon-input:not([hidden])')) {
            try { list = navigator.getGamepads?.(); } catch { /** Embedded with Gamepad disabled. */ }
        }
        const pad = pads(list, orbit());
        if (pad.active) source = pad.device;
        else if (source>=3 && !Array.from(list || []).some(p => p && p.connected !== false)) source = 0;
        put('gamepad',pad.mask);
        analog = pad;
    };
    function read() {
        const state = [held,edge,x,y,analog.move,analog.aim,source,wheel,originX,originY];
        if (dual.enabled()) dual.sample(state,analog);
        if (leave) x = y = -1;
        wheel = edge = 0;
        return state;
    }
    function store() {
        if (!edge && !wheel) return;
        if (queue.length===64) queue.shift();
        queue.push(read());
    }
    /** A complete tap has its own coordinates. Preserve it before another
     * press can overwrite the position between consecutive input polls. */
    function beforePress() {
        if (!held || (edge & 65536)) store();
    }
    function keep() { poll(); store(); }
    function sample(memory,ptr,skip) {
        poll();
        const state = queue.shift() || read();
        canvas.dataset.input = sources[state[6]];
        const target = new Int32Array(memory.buffer,ptr,dual.enabled()?17:11);
        target.set(state);
        target[10] = +skip;
    }
    function remap(sx,sy) {
        const map = (p,scale) => p<0 ? p : Math.floor((p+.5)*scale);
        x = map(x,sx);
        y = map(y,sy);
        originX = map(originX,sx);
        originY = map(originY,sy);
        for (const entry of queue) {
            for (const i of [2,8]) entry[i] = map(entry[i],sx);
            for (const i of [3,9]) entry[i] = map(entry[i],sy);
        }
    }
    return {sample,attach,keep,remap,rumble,bind:profile.bind};
}
