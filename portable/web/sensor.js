/** Resolve a separate sensor size without resizing the game, changing its
 * camera or selecting a different set of visible assets. */
export function sensor(game,image,paths,english) {
    const width=document.getElementById('photo-width');
    width.title=english?'Photo width. Keeps the camera aspect ratio.':'照片宽度，保持相机画幅比例。';
    width.setAttribute('aria-label',width.title);
    const height=w=>Math.round(w*game.height/game.width);
    let selected=0;
    const configure=()=>{
        width.disabled=paths.disabled || !+paths.value;
        width.value=width.disabled ? '0' : String(selected);
        if (!width.value) width.value='0';
    };
    width.onchange=()=>{ selected=+width.value; };
    paths.onchange=configure;
    return {
        open() {
            width.replaceChildren(new Option(english?'Native':'原尺寸','0'));
            const options=new Set([game.width*2,1280,1920,2560,3840]);
            for (const w of [...options].sort((a,b)=>a-b)) {
                if (w===game.width || w>3840 || height(w)>2160 || height(w)<90) continue;
                width.add(new Option(w+' px',String(w)));
            }
            configure();
        },
        resize(gpu) {
            image.width=(gpu && +width.value) || game.width;
            image.height=height(image.width);
        }
    };
}
