'use strict';
/** Follow a material slot between images. Keep image identity separate from its current users. */
const TenonTileUsers = (() => {
    const get = key => document.getElementById('tile-'+key);
    const root=get('requests'), rows=get('request-list'), summary=get('request-title');
    const track=get('tracking'), stop=get('unpin');
    let pinned=null;
    const valid=(x,limit)=>Number.isInteger(x) && x>=0 && x<limit;
    const matches=([material,slot])=>pinned && material===pinned.material && slot===pinned.slot;
    const title=(mat,slot,names)=>'材质 '+mat+' · '+names[slot];

    /** An invalid optional table must never hide or replace the independent tile coverage. */
    function inspect(map) {
        if (!Array.isArray(map?.requests) || map.requests.length>8 ||
            !valid(map.extraRequests,1281-map.requests.length) ||
            (map.extraRequests>0 && map.requests.length!==8)) return null;
        const seen=new Set();
        for (const request of map.requests) {
            if (!Array.isArray(request) || request.length!==4) return null;
            const [material,slot,owner,pixels]=request;
            if (!valid(material,256) || !valid(slot,5) || !valid(owner,256) ||
                !valid(pixels,8193) || !pixels) return null;
            const key=material*5+slot;
            if (seen.has(key)) return null;
            seen.add(key);
        }
        return map.requests;
    }

    /** Only follow a unique, validated request. Stay pinned while a channel is idle. */
    function find(maps) {
        if (!pinned) return null;
        const hits=maps.filter(map=>inspect(map)?.some(matches));
        return hits.length===1 ? hits[0] : null;
    }

    function show(map,names) {
        const items=inspect(map);
        root.hidden=!items && !pinned;
        rows.replaceChildren();
        track.hidden=!pinned;
        if (pinned) {
            const status=items?.some(matches) ? '正在跟随' : '本帧未记录';
            get('tracked').textContent=status+' · '+title(pinned.material,pinned.slot,names);
        }
        if (!items) {
            summary.textContent='没有完整的请求记录';
            return;
        }
        const count=items.length+map.extraRequests;
        summary.textContent=count ? '本帧请求 · '+count+' 个通道' : '本帧没有材质请求细节';
        if (map.extraRequests) summary.textContent+=' · 显示最大的 8 项';
        for (const request of items) {
            const [material,slot,owner,pixels]=request;
            const button=document.createElement('button');
            const label=document.createElement('span'), size=document.createElement('b');
            button.type='button';
            label.textContent=title(material,slot,names)+(material===owner?'':' ← 材质 '+owner);
            size.textContent=pixels+' px';
            const selected=!!matches(request);
            button.setAttribute('aria-pressed',String(selected));
            button.title=selected?'停止跟随':'在各帧跟随此材质通道';
            button.append(label,size);
            button.onclick=()=>{
                pinned=selected?null:{material,slot};
                show(map,names);
                rows.children[items.indexOf(request)]?.focus({preventScroll:true});
            };
            rows.append(button);
        }
    }
    stop.onclick=()=>{
        pinned=null;
        track.hidden=true;
        for (const b of rows.children) b.setAttribute('aria-pressed','false');
        if (!rows.children.length) root.hidden=true;
        get('image').focus({preventScroll:true});
    };
    return {show,find,reset(){pinned=null;}};
})();
