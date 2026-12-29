export function pad(memory, attach, bind) {
    const hints = document.querySelector('#tenon-player .hints');
    const sides = document.querySelectorAll('#tenon-player .touch div');
    const decode = new TextDecoder();
    function read(ptr) {
        const src = new Uint8Array(memory().buffer, ptr);
        const end = src.indexOf(0);
        if (end<0 || end>96) throw new Error('Bad control label');
        return decode.decode(src.slice(0,end));
    }
    return (kind,mask,icon,label) => {
        if (kind===-3) return bind(read(icon),mask);
        if (kind===-4) {
            const game=document.querySelector('#tenon-game');
            game.dataset.menu=String(mask);
            game.dispatchEvent(new Event('tenonmenu'));
            if (mask && document.pointerLockElement===game) document.exitPointerLock();
        } else if (kind===-2) {
            document.querySelector('#tenon-game').dataset.orbit = String(mask);
        } else if (kind===-1) {
            if (mask&1) hints.replaceChildren();
            if (mask&2) for (const side of sides) side.replaceChildren();
        } else if (kind===0) {
            for (const key of read(icon).trim().split(/\s+/)) {
                const item = document.createElement('kbd');
                item.textContent = key;
                hints.append(item);
            }
            const caption = document.createElement('span');
            caption.textContent = read(label);
            hints.append(caption);
        } else {
            const button = document.createElement('button');
            button.type = 'button';
            button.dataset.key = mask;
            button.textContent = read(icon);
            button.title = read(label);
            button.setAttribute('aria-label',button.title);
            if (kind===3) button.className = 'primary';
            sides[kind===1?0:1].append(button);
            attach(button);
        }
        return 1;
    };
}
