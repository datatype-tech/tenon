import {evidence} from './device-checks.js';

const el=(tag,content,id)=>{
    const n=document.createElement(tag);
    if (content) n.textContent=content;
    if (id) n.id=id;
    return n;
};

export function qualify(canvas,mixer,query) {
    const check=evidence(canvas,mixer);
    const open=el('button','设备验收','qa-open');
    const box=el('dialog',null,'qa-box');
    box.setAttribute('aria-labelledby','qa-heading');
    const head=el('div'), close=el('button','返回游戏','qa-close');
    head.append(el('h2','设备验收','qa-heading'),close);
    const label=el('p',check.system+(check.automated?' · 自动化测试，仅供参考':' · 仅在本机记录'));
    const hint=el('p','在实体设备上完成下列操作。确认画面、输入或声音正常后，逐项选择通过。');
    const notice=el('p',null,'qa-notice');notice.role='status';
    const table=el('div',null,'qa-table'), actions=el('div');
    const play=el('button','试听左 / 右','qa-play'), save=el('button','导出 JSON','qa-save');
    const build=query.get('build')?.trim().slice(0,96)||'local';
    actions.append(play,save);
    box.append(head,label,hint,table,notice,actions);
    document.body.append(open,box);
    const answers=new Map(), controls=new Map();
    for(const [key,name] of check.states()){
        const row=el('div'), detail=el('span'), topic=el('div'), buttons=el('div');
        const yes=el('button','通过'), no=el('button','异常');
        row.dataset.check=key;
        for(const [button,state] of [[yes,'pass'],[no,'fail']]){
            button.setAttribute('aria-label',name+' · '+button.textContent);
            button.onclick=()=>{
                if (state==='pass' && (check.automated || !check.states().find(r=>r[0]===key)[2])) return;
                answers.set(key,answers.get(key)===state ? '' : state);
                refresh();
            };
        }
        controls.set(key,{yes,no,detail});
        topic.append(el('strong',name),detail);buttons.append(yes,no);
        row.append(topic,buttons);
        table.append(row);
    }
    function refresh(){
        for(const [key,,ready,note] of check.states()){
            const {yes,no,detail}=controls.get(key);
            if (!ready && answers.get(key)==='pass') answers.delete(key);
            yes.disabled=!ready||check.automated;
            yes.setAttribute('aria-pressed',answers.get(key)==='pass');
            no.setAttribute('aria-pressed',answers.get(key)==='fail');
            detail.textContent=note;
        }
    }
    function report(){
        refresh();
        const tests=check.states().map(([id,,ready,detail,metrics])=>{
            const status=answers.get(id)||'blocked';
            return {id,status,detail,metrics:{...metrics,ready,automated:check.automated,confirmed:status==='pass'}};
        });
        return {schema:'tenon.hardware/1',time:new Date().toISOString(),system:check.system,build,tests};
    }
    open.onclick=()=>{refresh();box.showModal();};
    close.onclick=()=>box.close();
    box.onclose=()=>canvas.focus({preventScroll:true});
    play.onclick=async()=>{
        play.disabled=true;notice.textContent='正在试听，请留意音量。';
        answers.delete('audio');
        try {
            await check.listen();
            notice.textContent='已播放，请核对左侧和右侧的先后顺序。';
        } catch (e) { notice.textContent=e.message; }
        finally { play.disabled=false;refresh(); }
    };
    save.onclick=()=>{
        const url=URL.createObjectURL(new Blob([JSON.stringify(report(),null,2)],{type:'application/json'}));
        const link=el('a');link.href=url;link.download='tenon-device-'+Date.now()+'.json';link.click();
        setTimeout(()=>URL.revokeObjectURL(url),10000);
        notice.textContent='记录已生成，可导入 Tenon 验收矩阵。';
    };
    let last=0;
    const tick=now=>{
        check.poll();
        if (box.open && now-last>350) {refresh();last=now;}
        requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
}
