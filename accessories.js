/* એસેસરીઝ: script.js થી અલગ, ડેટા સેવ થતો નથી */
(function(){
const M=[0,3,6,9,12,18,24,30,36,42,48,54,60]; // મહિના
// WHO વૃદ્ધિ ધોરણ: વજન [મધ્યક, -2SD, -3SD] kg, ઊંચાઈ મધ્યક cm
const G={
 boy:{w:[[3.3,2.5,2.1],[6.4,5,4.4],[7.9,6.4,5.7],[8.9,7.1,6.4],[9.6,7.7,6.9],[10.9,8.8,7.8],[12.2,9.7,8.6],[13.3,10.5,9.4],[14.3,11.3,10],[15.3,12,10.6],[16.3,12.7,11.2],[17.3,13.4,11.8],[18.3,14.1,12.4]],
      h:[49.9,61.4,67.6,72,75.7,82.3,87.1,91.9,96.1,99.9,103.3,106.7,110],
      h2:[46.1,57.3,63.3,67.5,71,76.9,81,85.1,88.7,91.9,94.9,97.8,100.7],
      h3:[44.2,55.3,61.2,65.2,68.6,74,78,81.7,85,88,90.7,93.4,96.1]},
 girl:{w:[[3.2,2.4,2],[5.8,4.5,4],[7.3,5.7,5.1],[8.2,6.5,5.7],[8.9,7,6.3],[10.2,8.1,7.2],[11.5,9,8.1],[12.7,10,9],[13.9,10.8,9.6],[15,11.6,10.3],[16.1,12.3,10.9],[17.2,13,11.5],[18.2,13.7,12.1]],
      h:[49.1,59.8,65.7,70.1,74,80.7,85.7,90.7,95.1,99,102.7,106.2,109.4],
      h2:[45.4,55.6,61.2,65.3,68.9,74.9,79.3,83.6,87.4,90.9,94.1,97.1,99.9],
      h3:[43.6,53.5,58.9,62.9,66.3,72,76,80.1,83.6,86.9,89.8,92.6,95.2]}
};
const VAC=[['જન્મ સમયે',0,'BCG, પોલિયો-0, હિપેટાઇટિસ B'],['6 અઠવાડિયે',42,'પેન્ટા-1, પોલિયો-1, રોટા-1, fIPV-1, PCV-1'],['10 અઠવાડિયે',70,'પેન્ટા-2, પોલિયો-2, રોટા-2'],['14 અઠવાડિયે',98,'પેન્ટા-3, પોલિયો-3, રોટા-3, fIPV-2, PCV-2'],['9 થી 12 મહિને','9m','MR-1, PCV બૂસ્ટર, fIPV-3, વિટામિન A'],['16 થી 24 મહિને','16m','MR-2, DPT બૂસ્ટર-1, પોલિયો બૂસ્ટર, વિટામિન A'],['5 થી 6 વર્ષે','60m','DPT બૂસ્ટર-2']];
const $=id=>document.getElementById(id);
const date=id=>{ const v=$(id).value; if(!v) return null; const [y,m,d]=v.split('-').map(Number); return new Date(y,m-1,d); };
const show=d=>d.toLocaleDateString('gu-IN',{day:'numeric',month:'long',year:'numeric'});
const addM=(d,n)=>{ const x=new Date(d.getFullYear(),d.getMonth()+n,1); x.setDate(Math.min(d.getDate(),new Date(x.getFullYear(),x.getMonth()+1,0).getDate())); return x; };
const addD=(d,n)=>new Date(d.getFullYear(),d.getMonth(),d.getDate()+n);
function age(dob,to){
  let m=(to.getFullYear()-dob.getFullYear())*12+to.getMonth()-dob.getMonth();
  if(addM(dob,m)>to) m--;
  return {m, d:Math.round((to-addM(dob,m))/864e5)};
}
const lerp=(arr,m)=>{ let i=M.findIndex(x=>x>=m); if(i<=0) return arr[0]; const f=(m-M[i-1])/(M[i]-M[i-1]); return arr[i-1]+(arr[i]-arr[i-1])*f; };

const RUN={
  age(){
    const dob=date('aDob'); if(!dob||dob>new Date()) return 'સાચી જન્મ તારીખ પસંદ કરો';
    const a=age(dob,new Date());
    return `<b>${Math.floor(a.m/12)} વર્ષ ${a.m%12} મહિના ${a.d} દિવસ</b><br>કુલ ${a.m} મહિના`;
  },
  grow(){
    const dob=date('gDob'); if(!dob||dob>new Date()) return 'સાચી જન્મ તારીખ પસંદ કરો';
    const m=age(dob,new Date()).m; if(m>60) return 'આ મીટર 5 વર્ષ સુધીના બાળક માટે છે';
    const g=G[$('gSex').value], [med,l2,l3]=[0,1,2].map(k=>lerp(g.w.map(r=>r[k]),m));
    const ht=lerp(g.h,m), w=parseFloat($('gWt').value), h=parseFloat($('gHt').value);
    const line=(c,t)=>`<br><b style="color:${c}">${t}</b>`;
    let out=`ઉંમર: <b>${m} મહિના</b><hr>⚖️ આદર્શ વજન: <b>${med.toFixed(1)} kg</b>`;
    if(w>0) out+= w<l3?line('#b91c1c','🔴 અતિ ઓછું વજન') : w<l2?line('#a16207','🟡 ઓછું વજન') : line('#166534','🟢 ઓછા વજનમાં નથી');
    out+=`<hr>📏 આદર્શ ઊંચાઈ: <b>${ht.toFixed(1)} cm</b>`;
    if(h>0) out+= h<lerp(g.h3,m)?line('#b91c1c','🔴 ઊંચાઈ અતિ ઓછી') : h<lerp(g.h2,m)?line('#a16207','🟡 ઊંચાઈ ઓછી') : line('#166534','🟢 ઊંચાઈ ઓછી નથી');
    return out;
  },
  muac(){
    const v=parseFloat($('mCm').value); if(!(v>0)) return 'માપ cm માં લખો';
    return v<11.5?'<b style="color:#b91c1c">🔴 અતિ ગંભીર કુપોષણ (SAM): તરત આરોગ્ય કેન્દ્ર પર મોકલો</b>'
      : v<12.5?'<b style="color:#a16207">🟡 મધ્યમ કુપોષણ (MAM)</b>':'<b style="color:#166534">🟢 સામાન્ય</b>';
  },
  vac(){
    const dob=date('vDob'); if(!dob) return 'જન્મ તારીખ પસંદ કરો';
    return VAC.map(([lbl,off,list])=>`<p><b>${lbl}</b> (${show(typeof off==='number'?addD(dob,off):addM(dob,parseInt(off)))} થી)<br>${list}</p>`).join('');
  },
  edd(){
    const l=date('lmp'); if(!l||l>new Date()) return 'છેલ્લા માસિકની પ્રથમ તારીખ પસંદ કરો';
    const days=Math.floor((new Date()-l)/864e5);
    if(days>300) return 'તારીખ તપાસો';
    return `પ્રસૂતિની અંદાજિત તારીખ:<br><b>${show(addD(l,280))}</b><br>અત્યારે ${Math.floor(days/7)} અઠવાડિયા ${days%7} દિવસ`;
  }
};

const inp=(id,lbl,type='date',extra='')=>`<label>${lbl}<input id="${id}" type="${type}" ${extra}></label>`;
const TOOLS=[['age','🎂','ઉંમર ગણતરી'],['grow','📏','વજન અને ઊંચાઈ'],['muac','💪','MUAC માપ'],['vac','💉','રસીકરણ'],['edd','🤰','પ્રસૂતિ તારીખ']];
const card=(key,title,body)=>`<section id="sec_${key}"><h2>${title}</h2>${body}<button data-run="${key}">જુઓ</button><div class="acc-out" id="out_${key}"></div></section>`;
const menu=`<div id="accMenu">${TOOLS.map(([k,i,t])=>`<button data-tool="${k}"><span>${i}</span>${t}</button>`).join('')}</div>`;
function openTool(k){
  $('accMenu').style.display=k?'none':'grid';
  $('accBack').style.display=k?'block':'none';
  TOOLS.forEach(([n])=>$('sec_'+n).style.display=n===k?'block':'none');
  page.scrollTop=0;
}
const page=document.createElement('div');
page.id='accPage'; page.className='no-print';
page.innerHTML=`<style>
#accPage{display:none;position:fixed;inset:0;z-index:9999;background:#f4f7f6;color:#15272b;overflow:auto;padding:12px 12px 40px}
#accPage button{display:block;width:100%;min-height:46px;margin:8px 0;border:0;border-radius:12px;background:#0f5c56;color:#fff;font-family:inherit;font-weight:700;font-size:16px}
#accPage section{display:none;background:#fff;border:1px solid #dfe7e6;border-radius:14px;padding:0 12px;margin-bottom:10px}
#accPage h2{font-size:19px;color:#0f5c56;text-align:center}
#accMenu{display:grid;grid-template-columns:1fr 1fr;gap:12px}
#accPage #accMenu button{aspect-ratio:1;margin:0;background:#fff;color:#15272b;border:1px solid #dfe7e6;border-radius:20px;font-size:16px}
#accMenu span{display:block;font-size:46px}
#accPage label{display:block;font-size:13px;margin-bottom:8px}
#accPage input,#accPage select{display:block;width:100%;box-sizing:border-box;min-height:44px;font-size:16px;border:1px solid #dfe7e6;border-radius:10px;padding:8px;background:#fff;color:#15272b}
.acc-out{font-size:15px;line-height:1.7;padding-bottom:6px}
</style>
<button data-close="1">⬅️ મુખ્ય મેનૂ</button>
<button id="accBack" data-tool="">⬅️ એસેસરીઝ</button>
${menu}
${card('age','🎂 ઉંમર ગણતરી',inp('aDob','જન્મ તારીખ'))}
${card('grow','📏 આદર્શ વજન અને ઊંચાઈ',inp('gDob','જન્મ તારીખ')+'<label>બાળક<select id="gSex"><option value="girl">કન્યા</option><option value="boy">કુમાર</option></select></label>'+inp('gWt','હાલનું વજન (kg)','number','step="0.1" inputmode="decimal"')+inp('gHt','હાલની ઊંચાઈ (cm)','number','step="0.1" inputmode="decimal"'))}
${card('muac','💪 MUAC (6 થી 59 મહિના)',inp('mCm','બાવડાનો ઘેરાવો (cm)','number','step="0.1" inputmode="decimal"'))}
${card('vac','💉 રસીકરણ પત્રક',inp('vDob','જન્મ તારીખ'))}
${card('edd','🤰 પ્રસૂતિ તારીખ',inp('lmp','છેલ્લા માસિકની પ્રથમ તારીખ'))}`;
document.body.appendChild(page);

function addTile(){
  const grid=document.querySelector('.home-grid');
  if(!grid||grid.querySelector('[data-acc]')) return;
  grid.insertAdjacentHTML('beforeend','<button class="home-tile" data-acc="1" style="background:#fde9d6"><span class="h-ico">🧰</span><b>એસેસરીઝ</b><small>ઉંમર, વજન, રસી</small></button>');
}
new MutationObserver(addTile).observe(document.body,{childList:true,subtree:true});
addTile();
document.addEventListener('click',e=>{
  const tool=e.target.closest('[data-tool]');
  if(e.target.closest('[data-acc]')){ page.style.display='block'; openTool(''); }
  else if(tool) openTool(tool.dataset.tool);
  else if(e.target.closest('[data-close]')) page.style.display='none';
  else{ const b=e.target.closest('[data-run]'); if(b) $('out_'+b.dataset.run).innerHTML=RUN[b.dataset.run](); }
});
})();
