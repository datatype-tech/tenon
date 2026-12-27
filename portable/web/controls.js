const keys = {
    ArrowLeft: 1, KeyA: 1, ArrowRight: 2, KeyD: 2, ArrowUp: 4 | 2097152, KeyW: 16,
    ArrowDown: 8, KeyI: 524288, KeyS: 1048576, Space: 16, KeyJ: 32, KeyK: 64, ShiftLeft: 64, KeyL: 128,
    Enter: 256, NumpadEnter: 256, KeyP: 512, KeyR: 1024, KeyM: 2048, Escape: 4096|131072, Backspace: 4096,
    Tab: 8192, F2: 16384,
};

export function controls(canvas, enableAudio) {
    let held = 0, edge = 0, x = -1, y = -1, pointer = null;
    const devices = new Map();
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
        if (event.code === 'F11' || event.target.closest?.('#library,#display,#inspector,#studio')) return;
        if (event.target.closest?.('button,a') && ['Space', 'Enter', 'Tab'].includes(event.code)) return;
        if (keys[event.code] && (event.code !== 'Tab' || document.activeElement === canvas)) {
            event.preventDefault();
            put(event.code, keys[event.code]);
        }
    });
    canvas.addEventListener('focus', () => {
        document.querySelector('#tenon-input:not([hidden])')?.focus({preventScroll:true});
    });
    window.addEventListener('keyup', event => put(event.code, 0));
    window.addEventListener('blur', () => {
        devices.clear();
        held = 0;
        edge = pointer === null ? 0 : 65536;
        x = y = -1;
        pointer = null;
        for (const btn of document.querySelectorAll('.pressed')) btn.classList.remove('pressed');
    });

    const locate = event => {
        const rect = canvas.getBoundingClientRect();
        x = Math.floor((event.clientX - rect.left) * canvas.width / rect.width);
        y = Math.floor((event.clientY - rect.top) * canvas.height / rect.height);
    };
    canvas.addEventListener('pointermove', e => {
        if (e.pointerId === pointer || pointer === null) locate(e);
    });
    canvas.addEventListener('contextmenu', event => event.preventDefault());
    canvas.addEventListener('pointerdown', event => {
        if (pointer !== null || ![0,2].includes(event.button)) return;
        pointer = event.pointerId;
        canvas.setPointerCapture(pointer);
        const writing = document.querySelector('#tenon-input:not([hidden])');
        if (writing) event.preventDefault();
        (writing || canvas).focus({preventScroll: true});
        locate(event);
        if (!event.button) edge |= 32768;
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
    canvas.addEventListener('pointerleave', () => { if (pointer === null) x = y = -1; });
    function attach(button) {
        button.addEventListener('pointerdown', event => {
            event.preventDefault();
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
    for (const button of document.querySelectorAll('button[data-key]')) attach(button);
    const full = document.querySelector('#fullscreen');
    full.hidden = !document.fullscreenEnabled;
    full.onclick = async () => {
        try {
            if (document.fullscreenElement) await document.exitFullscreen();
            else await document.documentElement.requestFullscreen();
        } catch { full.hidden = true; }
        canvas.focus({preventScroll: true});
    };
    const sample = (memory, ptr) => {
        const pad = navigator.getGamepads?.()?.[0];
        let mask = 0, move = 0, aim = 0;
        if (pad && document.hasFocus()) {
            [16, 4096|128, 32, 512, 0, 64, 0, 0, 16384, 256, 0, 0, 4, 8, 1, 2]
                .forEach((value, i) => { if (pad.buttons[i]?.pressed) mask |= value; });
            if (pad.buttons[6]?.value > .2) mask |= 128;
            if (pad.buttons[7]?.value > .2) mask |= 32;
            move = Math.round((pad.axes[0] || 0) * 32767);
            aim = Math.round(-(pad.axes[3] || 0) * 32767);
            if (move < -15000) mask |= 4194304;
            if (move > 15000) mask |= 8388608;
            if (pad.axes[1] < -.3) mask |= 4;
            if (pad.axes[1] > .3) mask |= 8;
        }
        put('gamepad', mask);
        new Int32Array(memory.buffer, ptr, 6).set([held, edge, x, y, move, aim]);
        edge = 0;
    };
    return {sample,attach};
}
