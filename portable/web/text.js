/** A focused textarea lets the platform own composition, keyboard layout and
 * clipboard permissions. Only the committed edit commands enter BID's line. */
export function editor(memory, canvas, english) {
    const box = document.createElement('textarea');
    box.hidden = true;
    box.id = 'tenon-input';
    box.rows = 1;
    box.tabIndex = -1;
    box.autocapitalize = 'off';
    box.autocomplete = 'off';
    box.spellcheck = false;
    box.setAttribute('autocorrect', 'off');
    box.setAttribute('aria-label',english ? 'Game text input' : '游戏文字输入');
    document.body.append(box);
    let composing = false, selected = '';
    const encoder = new TextEncoder(), decoder = new TextDecoder();
    const events = [];
    function post(code, text = '') {
        if (box.hidden) return;
        if (code === 2 && events.at(-1)?.code === 2) events.pop();
        if (events.length < 64) events.push({code,text:text.slice(0,4096)});
    }
    function reset() {
        /** A non-empty context lets soft keyboards issue backward deletes. */
        box.value = '\u200b';
        box.setSelectionRange(1,1);
    }
    const keys = {ArrowLeft:3,ArrowRight:4,Home:5,End:6,Backspace:7,Delete:8,
        Enter:14,NumpadEnter:14,Escape:15,ArrowUp:16,ArrowDown:17};
    const mobile = {deleteContentBackward:7,deleteContentForward:8,deleteWordBackward:519,
        deleteWordForward:520,historyUndo:12,historyRedo:13,insertLineBreak:14,insertParagraph:14};
    box.onkeydown = e => {
        e.stopPropagation();
        if (e.isComposing || composing || e.keyCode === 229 || e.altKey) return;
        const ctrl = e.ctrlKey || e.metaKey;
        let code = keys[e.code] || keys[e.key];
        if (e.key === 'Tab' || e.code === 'Tab') code = e.shiftKey ? 16 : 17;
        if (ctrl) {
            if (e.code === 'KeyA') code = 9;
            if (e.code === 'KeyZ') code = e.shiftKey ? 13 : 12;
            if (e.code === 'KeyY') code = 13;
        }
        if (!code) return;
        e.preventDefault();
        if (e.repeat && code >= 9 && code <= 15) return;
        post(code + (e.shiftKey ? 256 : 0) + (ctrl ? 512 : 0));
    };
    box.addEventListener('compositionstart', () => { composing = true; });
    box.addEventListener('compositionupdate', e => post(2,e.data || ''));
    box.addEventListener('compositionend', e => {
        composing = false;
        post(e.data ? 1 : 2, e.data || '');
        reset();
    });
    box.onbeforeinput = e => {
        if (composing || e.isComposing) return;
        if (mobile[e.inputType]) {
            e.preventDefault();
            post(mobile[e.inputType]);
        }
    };
    box.oninput = e => {
        if (composing || e.isComposing) return;
        if (e.inputType !== 'insertFromComposition') {
            const value = e.data ?? box.value.replace(/^\u200b/,'');
            if (value) post(1,value);
        }
        reset();
    };
    box.onpaste = e => {
        if (composing) return;
        e.preventDefault();
        const value = e.clipboardData?.getData('text/plain');
        if (value) post(1,value);
    };
    box.oncopy = box.oncut = e => {
        if (composing) return;
        e.preventDefault();
        if (!selected || !e.clipboardData) return;
        e.clipboardData.setData('text/plain',selected);
        if (e.type === 'cut') post(18);
    };
    box.onblur = () => {
        if (composing) post(2);
        composing = false;
        reset();
    };
    return {
        writing(mode,x,y,h) {
            if (mode !== 2) {
                events.length = 0;
                composing = false;
                selected = '';
                box.hidden = !mode;
                box.value = '';
            }
            if (!mode) {
                canvas.focus({preventScroll:true});
                return 1;
            }
            if (box.hidden) return 0;
            const r = canvas.getBoundingClientRect();
            box.style.left = (r.x+x*r.width)+'px';
            box.style.top = (r.y+y*r.height)+'px';
            box.style.height = Math.max(1,h*r.height)+'px';
            if (mode === 1) {
                reset();
                box.focus({preventScroll:true});
            }
            return 1;
        },
        selection(ptr,n) {
            selected = decoder.decode(new Uint8Array(memory().buffer,ptr,n).slice());
        },
        edit(ptr,n) {
            const e = events.shift();
            if (!e) return 0;
            const out = new Uint8Array(memory().buffer,ptr,n+1);
            const target = out.buffer instanceof ArrayBuffer ? out.subarray(0,n) : new Uint8Array(n);
            const {written} = encoder.encodeInto(e.text,target);
            if (target.buffer!==out.buffer) out.set(target.subarray(0,written));
            out[written] = 0;
            return e.code;
        }
    };
}
