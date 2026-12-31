/** The movement contact is independent from the existing HUD/camera
 * pointer and action buttons. Only games that opt in reserve the left half. */
export function dualControls(canvas, profile) {
    const enabled = () => canvas.dataset.orbit==='2';
    const lock = () => enabled() && document.pointerLockElement===canvas;
    const reserved = () => canvas.dataset.menu==='1' ||
        document.querySelector('#tenon-input:not([hidden])');
    let pointer=null, ring, origin, radius, move=0, forward=0;
    let left=false, right=false, dx=0, dy=0, cancel=false;
    function reset() {
        move=forward=0;
        pointer=null;
        if (ring) ring.hidden=true;
    }
    function clear() {
        reset();
        left=right=false;
        dx=dy=0;
        cancel=true;
    }
    function key(e,pressed) {
        if (!enabled() || !['KeyQ','KeyE'].includes(e.code) || profile.keys.has(e.code)) return false;
        if (e.code==='KeyQ') left=pressed;
        else right=pressed;
        return true;
    }
    function down(e) {
        if (!enabled() || e.pointerType!=='touch' || reserved()) return false;
        const r=canvas.getBoundingClientRect();
        if (e.clientX>=r.left+r.width/2) return false;
        e.preventDefault();
        if (pointer!==null) return true;
        canvas.focus({preventScroll:true});
        canvas.setPointerCapture(e.pointerId);
        pointer=e.pointerId;
        origin=[e.clientX,e.clientY];
        radius=Math.max(32,Math.min(64,Math.min(r.width,r.height)*.16));
        if (!canvas.parentElement) return true;
        if (!ring) {
            ring=document.createElement('span');
            ring.className='tenon-stick';
            ring.setAttribute('aria-hidden','true');
            canvas.parentElement.append(ring);
        }
        ring.hidden=false;
        const parent=canvas.parentElement.getBoundingClientRect();
        Object.assign(ring.style,{left:e.clientX-parent.left+'px',top:e.clientY-parent.top+'px',
            width:2*radius+'px',height:2*radius+'px'});
        motion(e);
        return true;
    }
    function motion(e) {
        if (pointer!==null && e.pointerId===pointer) {
            const x=e.clientX-origin[0], y=e.clientY-origin[1], limit=Math.max(radius,Math.hypot(x,y));
            move=Math.round(32767*x/limit);
            forward=Math.round(-32767*y/limit);
            ring?.style.setProperty('--dx',x*radius/limit+'px');
            ring?.style.setProperty('--dy',y*radius/limit+'px');
            return true;
        }
        if (!lock() || e.pointerType==='touch') return false;
        const r=canvas.getBoundingClientRect();
        const scale=65536/Math.max(1,Math.min(r.width,r.height));
        dx+=scale*(e.movementX||0);
        dy-=scale*(e.movementY||0);
        return true;
    }
    function up(e) {
        if (pointer===null || pointer!==e.pointerId) return false;
        reset();
        return true;
    }
    function sample(state,pad) {
        state[11]=pointer===null ? pad.forward||0 : forward;
        state[12]=(right-left)*32767 || pad.turn || 0;
        if (pointer!==null) state[4]=move;
        state[13]=Math.round(dx);
        state[14]=Math.round(dy);
        state[15]=+cancel;
        state[16]=+lock();
        dx=dy=0;
        cancel=false;
    }
    canvas.addEventListener('dblclick',async event=>{
        if (!enabled() || reserved() || event.button || event.pointerType==='touch' || lock() ||
            event.sourceCapabilities?.firesTouchEvents) return;
        /** Keep click-and-drag available in embedded pages without pointer lock. */
        try { await canvas.requestPointerLock?.(); } catch {}
    });
    document.addEventListener('pointerlockchange',()=>{
        if (enabled()) { dx=dy=0; cancel=true; }
    });
    return {enabled,lock,clear,down,up,motion,key,sample};
}
