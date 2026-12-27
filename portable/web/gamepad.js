// The browser normalizes USB and Bluetooth controllers to the standard
// layout. Sony's unremapped HID layout also appears on some desktop hosts.
const sony = id => /dualshock|dualsense|wireless controller.*054c|054c.*(?:05c4|09cc|0ce6|0df2)/i.test(id);
const normal = [16,4096|128,32,512,0,64,128,32,16384,256,0,0,4,8,1,2];
const rawSony = [32,16,4096|128,512,0,64,128,32,16384,256];
const axis = x => Number.isFinite(x) ? Math.round(Math.max(-1,Math.min(x,1))*32767) : 0;

export function controller(pad, orbit) {
    const ps = sony(pad.id);
    const raw = ps && pad.mapping==='' && pad.axes.length >= 6 && pad.buttons.length < 16;
    const map = raw ? rawSony : normal;
    let mask = 0;
    for (let i=0;i<map.length;i++) {
        const button = pad.buttons[i];
        if (button?.pressed || ((i===6 || i===7) && button?.value>.2)) mask |= map[i];
    }
    if (raw && pad.axes.length >= 8) {
        if (pad.axes[6] < -.5) mask |= 1;
        if (pad.axes[6] > .5) mask |= 2;
        if (pad.axes[7] < -.5) mask |= 4;
        if (pad.axes[7] > .5) mask |= 8;
    }
    const move = axis(pad.axes[0]);
    const aim = axis(-pad.axes[raw ? 5 : 3]);
    if (orbit && (mask & 4)) mask |= 524288;
    if (orbit && (mask & 8)) mask |= 1048576;
    if (move < -15000) mask |= 4194304;
    if (move > 15000) mask |= 8388608;
    if (pad.axes[1] < -.3) mask |= 4;
    if (pad.axes[1] > .3) mask |= 8;
    const active = !!mask || Math.abs(move)>5242 || Math.abs(aim)>5570;
    return {mask,move,aim,active,device:ps ? 3 : 4};
}

export function gamepads() {
    let current = -1, previous = new Map();
    return (pads,orbit) => {
        const next = new Map();
        let active = -1;
        for (let i=0;i<(pads?.length || 0);i++) {
            const p = pads[i];
            if (!p || p.connected===false) continue;
            const state = controller(p,orbit);
            next.set(i,state);
            if (!state.active) continue;
            const old = previous.get(i);
            if (!old?.active || (state.mask & ~old.mask)) current = i;
            active = i;
        }
        previous = next;
        if (!next.get(current)?.active) current = active;
        return next.get(current) || {mask:0,move:0,aim:0,active:false,device:0};
    };
}
