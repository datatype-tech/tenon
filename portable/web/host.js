/** The linker drops unused WASI functions. Output streams are the only files
 * accessed by this player. Game assets are compiled into read-only pack data. */
export function wasi(memory, log) {
    const text = new TextDecoder();
    return {
        /** Some libc paths query environment variables at startup.
         * Expose an empty list in both the player and the offline editor. */
        environ_sizes_get(count, size) {
            const view = new DataView(memory().buffer);
            view.setUint32(count, 0, true);
            view.setUint32(size, 0, true);
            return 0;
        },
        environ_get: () => 0,
        fd_close: () => 8,
        /** cgltf also links its default stdio backend. The packed reader
         * replaces it. Expose no preopened directories to the module. */
        fd_fdstat_set_flags: () => 8,
        fd_prestat_get: () => 8,
        fd_prestat_dir_name: () => 8,
        fd_read: () => 8,
        path_open: () => 76,
        fd_seek: () => 70,
        fd_fdstat_get(fd, address) {
            if (fd !== 1 && fd !== 2) return 8;
            const bytes = new Uint8Array(memory().buffer, address, 24);
            bytes.fill(0);
            bytes[0] = 2;
            return 0;
        },
        fd_write(fd, vectors, count, written) {
            if (fd !== 1 && fd !== 2) return 8;
            const data = new DataView(memory().buffer);
            let total = 0;
            for (let i = 0; i < count; ++i) {
                const address = data.getUint32(vectors + 8 * i, true);
                const size = data.getUint32(vectors + 8 * i + 4, true);
                log(fd, text.decode(new Uint8Array(data.buffer, address, size).slice(), {stream: true}));
                total += size;
            }
            data.setUint32(written, total, true);
            return 0;
        },
        proc_exit(status) { throw new Error('WASI exit ' + status); }
    };
}

/** The same BID mixer runs on every target. Only scheduling and the final
 * stereo sink live here. Never hold a wasm view across memory.grow(). */
export function audio(memory) {
    let context, master, muted = false, time = 0, frames = 0;
    const pcm = new Float32Array(4096);
    let probe=false, heard=false;
    const button = document.querySelector('#audio');
    function set() {
        if (master) master.gain.value = muted ? 0 : 1;
        button.setAttribute('aria-pressed', String(muted));
    }
    function enable() {
        if (!window.AudioContext || button.disabled) return;
        if (!context) {
            try {
                context = new AudioContext({latencyHint: 'interactive'});
                master = context.createGain();
                master.connect(context.destination);
                set();
            } catch {
                button.disabled = true;
                return;
            }
        }
        if (context.state === 'suspended') context.resume().catch(() => {});
    }
    button.onclick = () => {
        enable();
        muted = !muted;
        set();
        document.querySelector('#tenon-game').focus({preventScroll: true});
    };
    function drain() {
        if (!frames || !context) return;
        const out = context.createBuffer(2, frames, 48000);
        for (let side = 0; side < 2; ++side) {
            const channel = out.getChannelData(side);
            for (let i = 0; i < frames; ++i) channel[i] = pcm[2 * i + side];
        }
        const source = context.createBufferSource();
        source.buffer = out;
        source.connect(master);
        time = Math.max(time, context.currentTime + .006);
        if (probe && !heard && !muted && pcm.subarray(0,frames*2).some(sample=>Math.abs(sample)>.001))
            source.onended=()=>{ if (context.state==='running' && !muted) heard=true; };
        source.start(time);
        time += out.duration;
        frames = 0;
    }
    return {
        enable, drain,
        observe() {
            probe=true;
            return {context:()=>context, active:()=>heard && !muted && context?.state==='running'};
        },
        queued() {
            if (!context || context.state !== 'running' || document.hidden) return 48000;
            return Math.max(0, Math.round((time - context.currentTime) * 48000)) + frames;
        },
        pcm(ptr, count) {
            if (!context || count < 0 || count > 256) return 0;
            if (frames + count > 2048) drain();
            pcm.set(new Float32Array(memory().buffer, ptr, 2 * count), 2 * frames);
            frames += count;
            return 1;
        },
        wave(ptr, bytes) {
            const link = document.querySelector('#wave');
            if (link.href) URL.revokeObjectURL(link.href);
            const wave = new Uint8Array(memory().buffer, ptr, bytes);
            link.href = URL.createObjectURL(new Blob([wave.buffer instanceof ArrayBuffer ? wave : wave.slice()], {type: 'audio/wav'}));
            link.hidden = false;
            link.dataset.bytes = String(bytes);
            return 1;
        }
    };
}

/** Scope records to this game and its URL, even on origins with several games. */
export function storage(memory, title, notice) {
    const encoder = new TextEncoder(), decoder = new TextDecoder();
    const key = name => 'tenon/' + location.pathname + '/' + title() + '/' + name;
    function slot(ptr) {
        const src = new Uint8Array(memory().buffer, ptr);
        const name = decoder.decode(src.slice(0, src.indexOf(0)));
        return key(name.endsWith('.tnr') ? 'replay.tnr' : name);
    }
    function replay() {
        try { return localStorage.getItem(key('replay.tnr')) || ''; }
        catch { return ''; }
    }
    return {
        replay,
        replace(text) {
            localStorage.setItem(key('replay.tnr'), text);
        },
        fetchSave(path, out, capacity) {
            try {
                const text = localStorage.getItem(slot(path));
                if (text === null) return -1;
                const bytes = encoder.encode(text);
                if (out && bytes.length > capacity) return -1;
                if (out) new Uint8Array(memory().buffer, out, bytes.length).set(bytes);
                return bytes.length;
            } catch { return -1; }
        },
        storeSave(path, data, size) {
            try {
                const id = slot(path);
                localStorage.setItem(id, decoder.decode(new Uint8Array(memory().buffer, data, size).slice()));
                if (id.endsWith('.tnr')) notice(true);
                return 1;
            } catch {
                notice(false);
                return 0;
            }
        }
    };
}
