/* એસેસરીઝ: script.js થી અલગ, ડેટા સેવ થતો નથી */
(function(){
const M=[0,3,6,9,12,18,24,30,36,42,48,54,60]; // મહિના
// WHO વૃદ્ધિ ધોરણ: વજન [મધ્યક, -2SD, -3SD] kg, ઊંચાઈ મધ્યક cm
const G={
 boy:{w:[[3.3,2.5,2.1],[6.4,5,4.4],[7.9,6.4,5.7],[8.9,7.1,6.4],[9.6,7.7,6.9],[10.9,8.8,7.8],[12.2,9.7,8.6],[13.3,10.5,9.4],[14.3,11.3,10],[15.3,12,10.6],[16.3,12.7,11.2],[17.3,13.4,11.8],[18.3,14.1,12.4]],
      h:[49.9,61.4,67.6,72,75.7,82.3,87.1,91.9,96.1,99.9,103.3,106.7,110]},
 girl:{w:[[3.2,2.4,2],[5.8,4.5,4],[7.3,5.7,5.1],[8.2,6.5,5.7],[8.9,7,6.3],[10.2,8.1,7.2],[11.5,9,8.1],[12.7,10,9],[13.9,10.8,9.6],[15,11.6,10.3],[16.1,12.3,10.9],[17.2,13,11.5],[18.2,13.7,12.1]],
      h:[49.1,59.8,65.7,70.1,74,80.7,85.7,90.7,95.1,99,102.7,106.2,109.4]}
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
    let out=`ઉંમર: ${m} મહિના<br>આદર્શ વજન: <b>${med.toFixed(1)} kg</b><br>આદર્શ ઊંચાઈ: <b>${lerp(g.h,m).toFixed(1)} cm</b>`;
    const w=parseFloat($('gWt').value);
    if(w>0){
      const [c,t]= w<l3?['#b91c1c','🔴 અતિ ઓછું વજન'] : w<l2?['#a16207','🟡 ઓછું વજન'] : ['#166534','🟢 ઓછા વજનમાં નથી'];
      out+=`<br><b style="color:${c}">${t}</b>`;
    }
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
const card=(key,title,body)=>`<details><summary>${title}</summary>${body}<button data-run="${key}">જુઓ</button><div class="acc-out" id="out_${key}"></div></details>`;
const page=document.createElement('div');
page.id='accPage'; page.className='no-print';
page.innerHTML=`<style>
#accPage{display:none;position:fixed;inset:0;z-index:9999;background:#f4f7f6;color:#15272b;overflow:auto;padding:12px 12px 40px}
#accPage button{display:block;width:100%;min-height:46px;margin:8px 0;border:0;border-radius:12px;background:#0f5c56;color:#fff;font-family:inherit;font-weight:700;font-size:16px}
#accPage details{background:#fff;border:1px solid #dfe7e6;border-radius:14px;padding:0 12px;margin-bottom:10px}
#accPage summary{min-height:56px;display:flex;align-items:center;font-weight:700;font-size:16px;color:#0f5c56}
#accPage label{display:block;font-size:13px;margin-bottom:8px}
#accPage input,#accPage select{display:block;width:100%;box-sizing:border-box;min-height:44px;font-size:16px;border:1px solid #dfe7e6;border-radius:10px;padding:8px;background:#fff;color:#15272b}
.acc-out{font-size:15px;line-height:1.7;padding-bottom:6px}
</style>
<button data-close="1">⬅️ મુખ્ય મેનૂ</button>
${card('age','🎂 ઉંમર ગણતરી',inp('aDob','જન્મ તારીખ'))}
${card('grow','📏 આદર્શ વજન અને ઊંચાઈ',inp('gDob','જન્મ તારીખ')+'<label>બાળક<select id="gSex"><option value="girl">કન્યા</option><option value="boy">કુમાર</option></select></label>'+inp('gWt','હાલનું વજન (kg)','number','step="0.1" inputmode="decimal"'))}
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
  if(e.target.closest('[data-acc]')) page.style.display='block';
  else if(e.target.closest('[data-close]')) page.style.display='none';
  else{ const b=e.target.closest('[data-run]'); if(b) $('out_'+b.dataset.run).innerHTML=RUN[b.dataset.run](); }
});
})();
