/** Retain the long edge on phones which start in portrait. Wait for
 * browser chrome and fullscreen animations to settle before reallocating. */
export function viewport(canvas, query, limit, number, instance, display, remap) {
    let automatic = !limit && !query.has('width') && !query.has('height');
    function pixels() {
        const longSide = Math.max(innerWidth, innerHeight);
        const shortSide = Math.min(innerWidth, innerHeight);
        const fit = Math.min(longSide, shortSide * 16 / 9) * (devicePixelRatio || 1);
        return Math.max(800,Math.min(2560,Math.ceil(fit / 16) * 16));
    }
    function mount(width, height) {
        canvas.width = width;
        canvas.height = height;
        document.documentElement.style.setProperty('--ratio', width / height);
    }
    function open(project=0) {
        if (project) automatic=false;
        const fixed = number('height',90,2160,0);
        const width = number('width',160,3840,fixed ? Math.round(fixed * 16 / 9) : project || pixels());
        const height = fixed || Math.round(width * 9 / 16);
        mount(width,height);
        return {width,height};
    }
    let wanted, changed;
    function pending(now) {
        if (!automatic) return false;
        const current = pixels();
        if (wanted!==current) {
            wanted = current;
            changed = now;
        }
        return wanted!==canvas.width && now-changed>=140;
    }
    /** The frame scheduler drains any queued GPU work before entering here.
     * Only switch sizes when the game has obtained a new pixel buffer. */
    function apply(now) {
        const height = wanted * 9 / 16;
        if (!instance().tenon_resize(wanted,height)) {
            changed = now + 3000;
            return;
        }
        remap(wanted/canvas.width,height/canvas.height);
        mount(wanted,height);
        display.refresh();
    }
    return {open,pending,apply};
}
