/** The browser normalizes USB and Bluetooth controllers to the standard
 * layout. Sony's unremapped HID layout also appears on some desktop hosts. */
const sony = id => /dualshock|dualsense|wireless controller.*054c|054c.*(?:05c4|09cc|0ce6|0df2)/i.test(id);
const normal = [16,4096|128,32,512,0,64,128,32,16384,256,0,0,4,8,1,2];
const rawSony = [2,0,1,3,4,5,6,7,8,9];
const buttons = ['PadCross','PadCircle','PadSquare','PadTriangle','PadL1','PadR1','PadL2','PadR2'];
export function inputMap() {
    const keys = new Map();
    const pad = normal.slice();
    function bind(key, mask) {
        if (key === 'Space' || key === 'PadCross') mask |= 1 << 29;
        const index = buttons.indexOf(key);
        if (index >= 0) pad[index] = index===1 ? mask|4096 : mask;
        else if (/^[A-Z]$/.test(key)) keys.set('Key'+key,mask);
        else if (/^[0-9]$/.test(key)) keys.set('Digit'+key,mask);
        else if (key==='Shift') keys.set('ShiftLeft',mask);
        else if (key==='MouseRight' || key==='Space') keys.set(key,mask);
        else return 0;
        return 1;
    }
    return {keys,pad,bind};
}
const axis = x => Number.isFinite(x) ? Math.round(Math.max(-1,Math.min(x,1))*32767) : 0;

export function controller(pad, orbit, profile=normal) {
    const ps = sony(pad.id);
    const raw = ps && pad.mapping==='' && pad.axes.length >= 6 && pad.buttons.length < 16;
    const count = raw ? rawSony.length : profile.length;
    let mask = 0;
    for (let i=0;i<count;i++) {
        const button = pad.buttons[i];
        if (button?.pressed || ((i===6 || i===7) && button?.value>.2)) mask |= profile[raw ? rawSony[i] : i];
    }
    if (raw && pad.axes.length >= 8) {
        if (pad.axes[6] < -.5) mask |= 1;
        if (pad.axes[6] > .5) mask |= 2;
        if (pad.axes[7] < -.5) mask |= 4;
        if (pad.axes[7] > .5) mask |= 8;
    }
    const move = axis(pad.axes[0]);
    const aim = axis(-pad.axes[raw ? 5 : 3]);
    const forward = orbit===2 ? axis(-pad.axes[1]) : 0;
    const turn = orbit===2 ? axis(pad.axes[2]) : 0;
    if (orbit && (mask & 4)) mask |= 524288;
    if (orbit && (mask & 8)) mask |= 1048576;
    if (move < -15000) mask |= 4194304;
    if (move > 15000) mask |= 8388608;
    if (pad.axes[1] < -.3) mask |= 4;
    if (pad.axes[1] > .3) mask |= 8;
    const active = !!mask || Math.abs(move)>5242 || Math.abs(aim)>5570 ||
        Math.abs(forward)>5570 || Math.abs(turn)>5570;
    return {mask,move,aim,forward,turn,active,device:ps ? 3 : 4};
}

export function gamepads(profile, route) {
    let current = -1, previous = new Map();
    return (pads,orbit) => {
        const next = new Map();
        let active = -1;
        for (let i=0;i<(pads?.length || 0);i++) {
            const p = pads[i];
            if (!p || p.connected===false) continue;
            const state = controller(p,orbit,profile);
            next.set(i,state);
            if (!state.active) continue;
            const old = previous.get(i);
            if (!old?.active || (state.mask & ~old.mask)) current = i;
            active = i;
        }
        previous = next;
        if (!next.get(current)?.active) current = active;
        route?.(pads,current);
        return next.get(current) || {mask:0,move:0,aim:0,active:false,device:0};
    };
}

/** Keep the last active controller through a neutral tick. Never send an
 * effect to the first enumerated pad just because it happens to exist. */
export function feedback(enabled) {
    let slot = -1, id, motor, playing = false;
    function stop() {
        if (playing) {
            playing = false;
            try { Promise.resolve(motor.reset?.()).catch(()=>{}); } catch { /** Unplugged. */ }
        }
    }
    function route(pads, current) {
        if (!enabled) return;
        const index = current < 0 ? slot : current;
        const pad = pads?.[index];
        if (!pad || pad.connected === false || (current < 0 && pad.id !== id)) {
            stop();
            motor = null;
            slot = -1;
            return;
        }
        if (index !== slot || pad.id !== id) stop();
        slot = index;
        id = pad.id;
        try { motor = pad.vibrationActuator; } catch { motor = null; }
    }
    function rumble(low, high, duration) {
        if (!motor || !(low>=0 && low<=65535 && high>=0 && high<=65535 &&
                        duration>=0 && duration<=1000)) return 0;
        if (!duration || !(low || high)) { stop(); return 1; }
        if (!document.hasFocus() || document.hidden) return 0;
        try {
            if (!motor.playEffect || (motor.effects && !motor.effects.includes('dual-rumble'))) return 0;
            const effect = motor.playEffect('dual-rumble', {
                duration, startDelay:0, strongMagnitude:low/65535, weakMagnitude:high/65535
            });
            playing = true;
            Promise.resolve(effect).catch(()=>{});
            return 1;
        } catch { return 0; }
    }
    return {route,rumble};
}
