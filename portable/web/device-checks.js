/** Device checks are enabled only by an explicit qualify=1 session.
 * Collect categories and counts locally. Do not record raw input or hardware IDs. */
const sony = p => p && p.connected !== false &&
    /dualshock|dualsense|wireless controller.*054c|054c.*(?:05c4|09cc|0ce6|0df2)/i.test(p.id);

export function evidence(canvas, mixer) {
    const d = canvas.dataset, automated = !!navigator.webdriver;
    const android = /Android/i.test(navigator.userAgentData?.platform || navigator.userAgent);
    const browser = /EdgA?\//.test(navigator.userAgent) ? 'Edge' :
        /Chrome\//.test(navigator.userAgent) ? 'Chrome' : 'Browser';
    const directions = new Set(), gaps = [];
    let contact, distance=0, touched=false, previous=0, last=0;
    let paired=false, removed=false, returned=false, padUsed=false, axis=false, button=false;
    let channels=false, checking=false;
    const audio = mixer.observe();
    canvas.addEventListener('pointerdown', e => {
        if (e.isTrusted && e.pointerType==='touch')
            contact = {id:e.pointerId,x:e.clientX,y:e.clientY};
    });
    canvas.addEventListener('pointermove', e => {
        if (!e.isTrusted || contact?.id !== e.pointerId) return;
        distance = Math.max(distance,Math.round(Math.hypot(e.clientX-contact.x,e.clientY-contact.y)));
    });
    for (const name of ['pointerup','pointercancel','lostpointercapture'])
        canvas.addEventListener(name,e => { if (contact?.id===e.pointerId) contact=null; });
    window.addEventListener('gamepaddisconnected',e=>{
        if (paired && e.isTrusted && e.gamepad?.index===index) removed=true;
    });
    let index=-1;
    function poll() {
        if (document.hidden) {last=0;return;}
        const frames=+d.frames||0;
        if (frames && frames!==previous) {
            if (d.input==='touch' && distance>=24) touched=true;
            directions.add(innerWidth>innerHeight);
            const now = performance.now();
            if (last && frames===previous+1 && !document.querySelector('#qa-box[open]')) {
                gaps.push(Math.round(now-last));
                if (gaps.length>240) gaps.shift();
            }
            last=now;
            previous=frames;
        }
        let pads;
        try { pads=Array.from(navigator.getGamepads?.() || []); } catch { return; }
        if (paired && !sony(pads[index])) removed=true;
        const pad=pads.find(sony);
        if (pad) {
            if (removed) returned=true;
            index=pad.index;
            paired=true;
            if (pad.axes.some(v=>Math.abs(v)>.48)) axis=true;
            if (pad.buttons.some(b=>b.pressed)) button=true;
            if (d.input==='playstation') padUsed=true;
        }
    }
    /** Use the actual game output context. Require a completed non-silent
     * game buffer as well as explicit human confirmation of the two channels. */
    async function listen() {
        if (checking) return;
        checking=true;
        channels=false;
        try {
            mixer.enable();
            const context=audio.context();
            if (!context) throw Error('此设备未开启音频');
            await context.resume();
            if (context.state!=='running' || context.destination.channelCount<2)
                throw Error('需要可用的立体声输出');
            const rate=context.sampleRate, length=Math.floor(rate*.95);
            const pulse=context.createBuffer(2,length,rate);
            for (let side=0;side<2;side++) {
                const data = pulse.getChannelData(side), offset=Math.floor(rate*(.04+.5*side));
                const size=Math.floor(rate*.35);
                for (let i=0;i<size;i++)
                    data[i+offset]=.09*Math.sin(Math.PI*i/size)**2*Math.sin(2*Math.PI*560*i/rate);
            }
            const node=context.createBufferSource();
            node.buffer=pulse;node.connect(context.destination);
            await new Promise(resolve=>{node.onended=resolve;node.start();});
            node.disconnect();
            channels=context.state==='running';
        } finally { checking=false; }
    }
    function states() {
        const adapter=d.adapter||'none', renderer=d.renderer||'pending', completed=+d.completed||0;
        const webgpu=renderer==='webgpu' && adapter==='device' && completed>=8 && d.state!=='error';
        const switched=directions.size===2;
        const pad=paired && axis && button && padUsed && returned;
        const output=audio.active();
        const times=gaps.slice().sort((a,b)=>a-b);
        const stats=times.length>=15 ? {p50ms:times[Math.floor(times.length*.5)],
            p95ms:times[Math.floor(times.length*.95)], samples:times.length} : {};
        const render={adapter,renderer,completed,width:+d.film||0,height:+d.rows||0,...stats};
        return [
            ['webgpu','WebGPU',webgpu,renderer==='webgpu'?
                (adapter==='fallback'?'软件适配器':completed+' 帧已完成 · 至少 8 帧'):'请使用硬件 WebGPU',render],
            ['touch','触屏',touched,'在游戏画面上拖动至少 24 px · '+distance+' px',{distance}],
            ['android','Android',webgpu && android && touched && switched,
                android?(switched?'已切换方向，请核对布局':'在游戏中切换横竖屏'):'请在 Android 浏览器测试',
                {...render,switched,distance}],
            ['playstation','PS 手柄',pad,!paired?'连接手柄并按下按键':!axis||!button||!padUsed?
                '在游戏中使用摇杆和按键':!returned?'断开后重新连接':'已重连，请确认游戏响应',
                {paired,axis,button,returned,padUsed}],
            ['audio','游戏声音',output && channels,!output?'先进入游戏并确认声音开启':
                channels?'确认游戏声音和先左后右的提示音':'听到游戏声音后再试听左右声道',{output,channels}]
        ];
    }
    const system=(android?'Android':(navigator.userAgentData?.platform||'Web'))+' · '+browser;
    return {states,poll,listen,system,automated};
}
