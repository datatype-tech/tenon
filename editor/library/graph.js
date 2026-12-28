'use strict';
const $=s=>document.getElementById(s);
const data=JSON.parse($('graph').textContent);
const index=new Map(data.nodes.map(n=>[n.id,{...n,in:[],out:[],local:[],issues:[]}]));
for(const e of data.edges){
    if(e.from===e.to) index.get(e.from).local.push(e);
    else {index.get(e.from).out.push(e); index.get(e.to).in.push(e);}
}
for(const issue of data.issues) index.get(issue.file)?.issues.push(issue);
const entries=[...index.values()];
const hasIssue=n=>n.missing||n.issues.length;
const count=items=>new Set(items.map(e=>e.from)).size;
const base=name=>name.split('/').pop();
const size=b=>b<1024?b+' B':b<1048576?(b/1024).toFixed(1)+' KiB':(b/1048576).toFixed(2)+' MiB';
const create=(tag,str,cls='')=>{
    const node=document.createElement(tag);
    node.textContent=str;
    node.className=cls;
    return node;
};
let filter='all', current, cursor=-1, limit=100;
const stack=[], tabs=['all','unused','problems','imports'];
function list(){
    $('list').replaceChildren();
    for(const k of tabs) $(k).setAttribute('aria-pressed',k===filter);
    const needle=$('q').value.toLowerCase().trim();
    const match=entries.filter(n=>(filter==='all'||(filter==='imports'?n.import:filter==='unused'?n.unreferenced:hasIssue(n)))&&
        (!needle||n.id.toLowerCase().includes(needle)||[...n.in,...n.out,...n.local].some(e=>
            (e.entity+' '+e.field+' '+(e.target||'')).toLowerCase().includes(needle))));
    if(!match.length) $('list').append(create('p','没有匹配的文件'));
    for(const n of match.slice(0,limit)){
        const b=create('button','','asset');
        b.setAttribute('aria-current',String(n===current));b.title=n.id;
        b.append(create('strong',base(n.id)),create('small',n.id.substring(0,n.id.lastIndexOf('/'))||'项目根目录'));
        if(hasIssue(n)) b.append(create('i',n.missing?'缺失':'!'));
        else if(n.in.length) b.append(create('em',n.in.length));
        b.onclick=()=>openNode(n);
        $('list').append(b);
    }
    if(match.length>limit){
        const more=create('button','再显示 100 项');more.onclick=()=>{limit+=100;list();};$('list').append(more);
    }
}
function site(e){
    return (e.line?'L'+e.line+'   ':'')+(e.entity?e.entity+' · ':'')+e.field+(e.target?' → '+e.target:'');
}
function lane(which,n){
    const items=n[which], groups=new Map();
    for(const e of items){
        const id=which==='in'?e.from:e.to;
        if(!groups.has(id)) groups.set(id,[]);
        groups.get(id).push(e);
    }
    $(which+'Count').textContent=groups.size;
    const panel=$(which);panel.replaceChildren();
    if(!groups.size) panel.append(create('p',which==='in'?'没有静态引用记录':'没有外部依赖'));
    for(const [id,sites] of groups){
        const card=create('div','','link');
        const button=create('button',id,index.get(id).missing?'bad':'');
        const split=id.lastIndexOf('/')+1;
        button.replaceChildren(create('small',id.slice(0,split)),create('strong',id.slice(split)));
        button.onclick=()=>openNode(index.get(id));card.append(button);
        card.append(create('span',site(sites[0])));
        if(sites.length>1){
            const box=create('details','');
            box.append(create('summary','还有 '+(sites.length-1)+' 处'));
            for(const edge of sites.slice(1)) box.append(create('span',site(edge)));
            card.append(box);
        }
        panel.append(card);
    }
}
function openNode(n,record=true){
    if(!n || current===n) return;
    if(record){stack.splice(cursor+1);stack.push(n);cursor++;}
    current=n;
    $('back').disabled=cursor<=0;$('next').disabled=cursor>=stack.length-1;
    $('folder').textContent=n.id.substring(0,n.id.lastIndexOf('/'))||'项目根目录';
    $('file').textContent=base(n.id);$('kind').textContent=n.kind.toUpperCase();
    $('meta').textContent=(n.missing?'文件缺失':size(n.size))+'   ·   '+count(n.in)+' 个文件引用   ·   '+
        n.in.length+' 个引用位置'+(data.draft===n.id?'   ·   当前草稿':'');
    if(n.import) $('meta').textContent+='   ·   '+n.import.tool+' '+n.import.options.join(' ')+'   /   '+n.import.label;
    $('issues').replaceChildren();
    for(const i of n.issues) $('issues').append(create('div',(i.line?'L'+i.line+'  ':'')+i.detail,i.level));
    if(n.missing) $('issues').append(create('div','资源不存在，请根据左侧来源检查路径。','error'));
    inspectWorld(n);
    lane('in',n);lane('out',n);
    $('local').hidden=!n.local.length;$('local').open=false;
    const internal=$('local').querySelector('div');internal.replaceChildren();
    for(const edge of n.local) internal.append(create('span',site(edge)));
    list();document.querySelector('.asset[aria-current=true]')?.scrollIntoView({block:'nearest'});
    document.querySelector('section').scrollTop=0;
}
$('q').oninput=()=>{limit=100;list();};
$('imports').hidden=!entries.some(n=>n.import);
for(const name of tabs) $(name).onclick=()=>{filter=name;limit=100;list();};
$('back').onclick=()=>openNode(stack[--cursor],false);
$('next').onclick=()=>openNode(stack[++cursor],false);
$('project').textContent=data.project;
$('problems').textContent='异常 '+entries.filter(hasIssue).length;
$('total').textContent=entries.length+' 个文件   /   '+data.edges.length+' 处引用';
if(!entries.length) document.querySelector('main').replaceChildren(create('p','工程内尚无可索引的资源。'));
else openNode(index.get(data.draft)||entries.find(hasIssue)||entries.find(n=>n.world)||entries.find(n=>n.kind==='tnm')||entries[0]);
