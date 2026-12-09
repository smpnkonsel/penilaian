/* Koreksi LJK: cetak template, pindai foto, nilai masuk ke koleksi "nilai" (sama dengan Input Nilai) */

const HURUF=["A","B","C","D","E"];
/* Geometri lembar (mm, A4). Dipakai bersama oleh pencetak dan pembaca. */
const MK=[[12,12],[198,12],[12,285],[198,285]];            // pusat penanda: KiriAtas, KananAtas, KiriBawah, KananBawah
const bSoal=(q,o)=>[(q<25?36:126)+o*9,100+(q%25)*7];      // pusat bulatan soal q (0..49), opsi o
const bId=(k,d)=>[k?180:165,34+d*5.5];                     // pusat bulatan No. Absen: k=0 puluhan, 1 satuan; d=digit 0..9
const TUJUAN=[
  {k:"STS",lbl:"STS (Sumatif Tengah Semester)",jenis:"STS",tp:"",cid:"sts"},
  {k:"SAS",lbl:"SAS (Sumatif Akhir Semester)",jenis:"SAS",tp:"",cid:"sas"},
  ...Array.from({length:10},(_,i)=>({k:"UH "+(i+1),lbl:"UH "+(i+1)+" (Sumatif)",jenis:"Sumatif",tp:"UH "+(i+1),cid:"s"+(i+1)}))];

/* Pengaturan scan kamera */
const SCAN_LEBAR=1280;   // sisi terpanjang frame yang dianalisis (px)
const SCAN_JEDA=100;     // jeda antar analisis (ms)
const SCAN_STABIL=2;     // pembacaan identik berturut-turut sebelum hasil diterima

/* ---------- pengolahan gambar ---------- */
async function muatGambar(f){
  let bmp;
  try{bmp=await createImageBitmap(f,{imageOrientation:"from-image"})}
  catch(e){bmp=await new Promise((ok,no)=>{const i=new Image();i.onload=()=>ok(i);i.onerror=()=>no(new Error("Foto tidak bisa dibuka."));i.src=URL.createObjectURL(f)})}
  const w0=bmp.width||bmp.naturalWidth,h0=bmp.height||bmp.naturalHeight,sc=Math.min(1,1800/Math.max(w0,h0));
  const cv=document.createElement("canvas");cv.width=Math.round(w0*sc);cv.height=Math.round(h0*sc);
  const cx=cv.getContext("2d",{willReadFrequently:true});cx.drawImage(bmp,0,0,cv.width,cv.height);
  return olahCanvas(cv)}
function olahCanvas(cv){
  const W=cv.width,H=cv.height,d=cv.getContext("2d",{willReadFrequently:true}).getImageData(0,0,W,H).data,gray=new Uint8Array(W*H);
  for(let i=0;i<W*H;i++)gray[i]=(d[4*i]*77+d[4*i+1]*150+d[4*i+2]*29)>>8;
  return{cv,gray,W,H}}

function otsu(g){
  const h=new Array(256).fill(0);for(let i=0;i<g.length;i+=3)h[g[i]]++;
  let tot=0,sum=0;for(let i=0;i<256;i++){tot+=h[i];sum+=i*h[i]}
  let wB=0,sB=0,best=0,T=128;
  for(let t=0;t<256;t++){wB+=h[t];if(!wB)continue;const wF=tot-wB;if(!wF)break;sB+=t*h[t];
    const mB=sB/wB,mF=(sum-sB)/wF,v=wB*wF*(mB-mF)**2;if(v>best){best=v;T=t}}
  return T}

/* cari 4 kotak hitam penanda: kandidat dari seluruh gambar, lalu ambil yang terluar di tiap sudut */
function cariPenanda({gray,W,H},T){
  const mx=Math.max(W,H),maxS=mx*.15,minS=Math.max(8,mx*.012);
  const seen=new Uint8Array(W*H),cand=[];
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){
    const p=y*W+x;if(seen[p]||gray[p]>=T)continue;
    const stk=[p];seen[p]=1;let n=0,sx=0,sy=0,a=x,b=x,c=y,e=y;
    while(stk.length){const q=stk.pop(),qx=q%W,qy=(q-qx)/W;n++;sx+=qx;sy+=qy;
      if(qx<a)a=qx;if(qx>b)b=qx;if(qy<c)c=qy;if(qy>e)e=qy;
      if(qx>0&&!seen[q-1]&&gray[q-1]<T){seen[q-1]=1;stk.push(q-1)}
      if(qx<W-1&&!seen[q+1]&&gray[q+1]<T){seen[q+1]=1;stk.push(q+1)}
      if(qy>0&&!seen[q-W]&&gray[q-W]<T){seen[q-W]=1;stk.push(q-W)}
      if(qy<H-1&&!seen[q+W]&&gray[q+W]<T){seen[q+W]=1;stk.push(q+W)}}
    const bw=b-a+1,bh=e-c+1;
    if(bw<minS||bh<minS||bw>maxS||bh>maxS||n/(bw*bh)<.5||bw/bh<.6||bw/bh>1.67)continue;
    cand.push([sx/n,sy/n,(bw+bh)/2])}
  if(cand.length<4)return null;
  const pick=f=>cand.reduce((m,q)=>f(q)>f(m)?q:m);
  const out=[pick(q=>-(q[0]+q[1])),pick(q=>q[0]-q[1]),pick(q=>q[1]-q[0]),pick(q=>q[0]+q[1])];   // KiriAtas, KananAtas, KiriBawah, KananBawah
  if(new Set(out).size<4)return null;
  const d=(p,q)=>Math.hypot(p[0]-q[0],p[1]-q[1]),sz=out.map(q=>q[2]);
  const w=(d(out[0],out[1])+d(out[2],out[3]))/2,h=(d(out[0],out[2])+d(out[1],out[3]))/2;
  if(h<1||w/h<.45||w/h>.95||Math.max(...sz)/Math.min(...sz)>2.5)return null;   // bentuk harus mirip kertas A4 tegak
  return out.map(q=>[q[0],q[1]])}

/* transformasi perspektif: koordinat lembar (mm) -> piksel foto */
function homografi(src,dst){
  const A=[];
  for(let i=0;i<4;i++){const [x,y]=src[i],[u,v]=dst[i];
    A.push([x,y,1,0,0,0,-u*x,-u*y,u],[0,0,0,x,y,1,-v*x,-v*y,v])}
  for(let c=0;c<8;c++){let p=c;for(let r=c+1;r<8;r++)if(Math.abs(A[r][c])>Math.abs(A[p][c]))p=r;
    [A[c],A[p]]=[A[p],A[c]];if(Math.abs(A[c][c])<1e-9)return null;
    for(let r=0;r<8;r++){if(r===c)continue;const f=A[r][c]/A[c][c];for(let k=c;k<9;k++)A[r][k]-=f*A[c][k]}}
  return A.map((r,i)=>r[8]/r[i])}
const proj=(h,x,y)=>{const w=h[6]*x+h[7]*y+1;return[(h[0]*x+h[1]*y+h[2])/w,(h[3]*x+h[4]*y+h[5])/w]};

function baca(im,h,n,opsi){
  const pt=(x,y,rs,na)=>{let s=0,m=0;
    for(const r of rs){const k=r?na:1;for(let a=0;a<k;a++){const t=a/k*6.2832,[u,v]=proj(h,x+r*Math.cos(t),y+r*Math.sin(t)),px=Math.round(u),py=Math.round(v);
      if(px<0||py<0||px>=im.W||py>=im.H)continue;s+=im.gray[py*im.W+px];m++}}
    return m?s/m:255};
  const b1=(x,y)=>({i:pt(x,y,[0,.6,1.1,1.6],8),r:pt(x,y,[3.1,3.4,3.7],12)});   // i = isi bulatan, r = kertas di sekitarnya
  const idm=[0,1].map(k=>Array.from({length:10},(_,d)=>b1(...bId(k,d))));
  const sm=Array.from({length:n},(_,q)=>Array.from({length:opsi},(_,o)=>b1(...bSoal(q,o))));
  const rr=[...idm.flat(),...sm.flat()].map(b=>b.r).sort((a,b)=>a-b),paper=rr[rr.length>>1]||200;
  const fill=b=>Math.max(0,(paper-b.i)/paper);
  const pilih=g=>{const f=g.map(fill),mx=Math.max(...f),mk=f.map((v,i)=>v>=.2&&v>=.6*mx?i:-1).filter(i=>i>=0);
    return mk.length===1?mk[0]:mk.length?-2:-1};                                  // -1 kosong, -2 ganda
  const dg=idm.map(pilih);
  return{absen:dg[0]>=0&&dg[1]>=0?dg[0]*10+dg[1]:null,jwb:sm.map(pilih)}}

function analisis(im,n,opsi){
  const pt=cariPenanda(im,otsu(im.gray));if(!pt)return null;
  const h=homografi(MK,pt);if(!h)return null;
  return baca(im,h,n,opsi)}

/* PDF hasil scan printer: tiap halaman jadi satu canvas (butuh pdf.js di index.html) */
async function halamanPdf(f){
  const L=window.pdfjsLib;if(!L)throw new Error("Pembaca PDF belum termuat. Periksa koneksi internet.");
  L.GlobalWorkerOptions.workerSrc="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
  const pdf=await L.getDocument({data:await f.arrayBuffer()}).promise,out=[];
  for(let i=1;i<=pdf.numPages;i++){
    const pg=await pdf.getPage(i),v0=pg.getViewport({scale:1}),sc=1800/Math.max(v0.width,v0.height),vp=pg.getViewport({scale:sc});
    const cv=document.createElement("canvas");cv.width=Math.round(vp.width);cv.height=Math.round(vp.height);
    await pg.render({canvasContext:cv.getContext("2d",{willReadFrequently:true}),viewport:vp}).promise;out.push(cv)}
  return out}

async function pindai(j,n,opsi){
  const im=j.cv?olahCanvas(j.cv):await muatGambar(j.file),r=analisis(im,n,opsi);
  if(!r)throw new Error("Empat kotak hitam di sudut kertas tidak terdeteksi. Foto seluruh kertas dengan cahaya merata, posisi tegak.");
  const tc=document.createElement("canvas");tc.width=150;tc.height=Math.round(im.H*150/im.W);
  tc.getContext("2d").drawImage(im.cv,0,0,tc.width,tc.height);
  return{...r,thumb:tc.toDataURL("image/jpeg",.6)}}

/* ---------- modul halaman ---------- */
export function buatLjk(c){
  const {$,esc,slug,keyS,toast}=c;
  const S={init:0,kls:[],mp:"",tj:"STS",n:20,opsi:4,kunci:"",hasil:[]};
  const siswaKelas=()=>c.siswa().filter(s=>S.kls.includes(s.kelas))
    .sort((a,b)=>String(a.kelas).localeCompare(String(b.kelas),"id",{numeric:true})||String(a.nama).localeCompare(String(b.nama),"id"));
  const kelasTeks=()=>S.kls.join(" + ");
  const kunciArr=()=>[...S.kunci.toUpperCase().replace(/[^A-Z]/g,"")].map(ch=>HURUF.indexOf(ch));
  const kunciOk=()=>{const k=kunciArr();return k.length===S.n&&k.every(x=>x>=0&&x<S.opsi)};
  const kkey=()=>"ljk_kunci:"+slug(S.mp)+":"+slug(S.tj);
  const muatKunci=()=>{try{const o=JSON.parse(localStorage.getItem(kkey())||"null");
    if(o){S.kunci=o.kunci||"";S.n=o.n||S.n;S.opsi=o.opsi||S.opsi}else S.kunci=""}catch(e){}};
  const simpanKunci=()=>{try{localStorage.setItem(kkey(),JSON.stringify({kunci:S.kunci,n:S.n,opsi:S.opsi}))}catch(e){}};
  const hitung=(r,kun)=>{let b=0,k=0,g=0;kun.forEach((a,i)=>{const j=r.jwb[i];if(j===a)b++;else if(j===-1)k++;else if(j===-2)g++});
    return{b,k,g,s:kun.length?Math.round(b/kun.length*1000)/10:0}};

  function svgLjk(){
    const T=TUJUAN.find(x=>x.k===S.tj);
    let s=`<svg xmlns="http://www.w3.org/2000/svg" width="210mm" height="297mm" viewBox="0 0 210 297" font-family="Arial,Helvetica,sans-serif">`;
    MK.forEach(([x,y])=>s+=`<rect x="${x-4}" y="${y-4}" width="8" height="8" fill="#000"/>`);
    s+=`<text x="105" y="22" font-size="5" font-weight="bold" text-anchor="middle">LEMBAR JAWABAN ${esc(T.k)}</text>`;
    s+=`<text x="22" y="36" font-size="3.4">Mapel : ${esc(S.mp)}</text><text x="22" y="44" font-size="3.4">Kelas  : ${esc(kelasTeks())}</text>`;
    s+=`<text x="22" y="54" font-size="3.4">Nama  : ..............................................</text>`;
    s+=`<text x="22" y="64" font-size="3.4">Tanggal : ......................</text>`;
    s+=`<text x="22" y="76" font-size="2.6" fill="#444">Hitamkan satu bulatan penuh dengan pensil 2B / pulpen hitam.</text>`;
    s+=`<text x="172.5" y="26" font-size="3" font-weight="bold" text-anchor="middle">No. Absen</text>`;
    s+=`<text x="165" y="30" font-size="2.2" text-anchor="middle">Puluhan</text><text x="180" y="30" font-size="2.2" text-anchor="middle">Satuan</text>`;
    for(let k=0;k<2;k++)for(let d=0;d<10;d++){const [x,y]=bId(k,d);
      s+=`<circle cx="${x}" cy="${y}" r="2.5" fill="none" stroke="#000" stroke-width=".3"/>`;
      s+=`<text x="${x-5}" y="${y+1}" font-size="2.6" text-anchor="middle">${d}</text>`}
    for(let col=0;col<(S.n>25?2:1);col++)for(let o=0;o<S.opsi;o++)
      s+=`<text x="${(col?126:36)+o*9}" y="94" font-size="3" font-weight="bold" text-anchor="middle">${HURUF[o]}</text>`;
    for(let q=0;q<S.n;q++){const [x0,y]=bSoal(q,0);
      s+=`<text x="${x0-8}" y="${y+1}" font-size="3" text-anchor="end">${q+1}.</text>`;
      for(let o=0;o<S.opsi;o++){const [x]=bSoal(q,o);s+=`<circle cx="${x}" cy="${y}" r="2.5" fill="none" stroke="#000" stroke-width=".3"/>`}}
    return s+"</svg>"}
  function cetak(){
    const w=window.open("","_blank");if(!w){toast("Pop-up diblokir. Izinkan pop-up lalu coba lagi.");return}
    w.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>LJK ${esc(S.tj)}</title><style>@page{size:A4;margin:0}html,body{margin:0}svg{display:block}</style></head><body>${svgLjk()}</body></html>`);
    w.document.close();setTimeout(()=>w.print(),400)}

  async function proses(files){
    const p0=$("lps"),jobs=[];
    for(const f of files){
      if(/\.pdf$/i.test(f.name)||f.type==="application/pdf"){
        if(p0)p0.textContent="Membaca "+f.name+"…";
        try{(await halamanPdf(f)).forEach((cv,i)=>jobs.push({nama:f.name+" · hal. "+(i+1),cv}))}
        catch(e){S.hasil.push({nama:f.name,err:"PDF tidak bisa dibaca: "+(e.message||e),absen:null,sid:"",jwb:[],thumb:"",buka:false});rHasil()}}
      else jobs.push({nama:f.name,file:f})}
    for(let i=0;i<jobs.length;i++){
      const p=$("lps");if(p)p.textContent=`Memproses ${i+1}/${jobs.length}…`;
      const r={nama:jobs[i].nama,err:"",absen:null,sid:"",jwb:[],thumb:"",buka:false};
      try{const o=await pindai(jobs[i],S.n,S.opsi);Object.assign(r,o);
        const s=siswaKelas()[o.absen-1];if(o.absen&&s)r.sid=s.id}
      catch(e){r.err=e.message||String(e)}
      S.hasil.push(r);rHasil();await new Promise(ok=>setTimeout(ok))}
    const p=$("lps");if(p)p.textContent=""}

  function siapSimpan(){
    const cnt=new Map();S.hasil.forEach(r=>{if(r.sid)cnt.set(r.sid,(cnt.get(r.sid)||0)+1)});
    return{cnt,siap:S.hasil.filter(r=>!r.err&&r.sid&&cnt.get(r.sid)===1)}}

  async function simpan(){
    const T=TUJUAN.find(x=>x.k===S.tj),kun=kunciArr(),sis=siswaKelas(),{siap}=siapSimpan();
    const lama=new Map();
    c.nilai().filter(n=>S.kls.includes(n.kelas)&&n.mapel===S.mp&&n.jenis===T.jenis&&(n.tp||"")===T.tp).forEach(n=>lama.set(n.kelas+"|"+keyS(n),n));
    const items=[],pakai=new Set();let timpa=0;
    for(const r of siap){const s=sis.find(x=>x.id===r.sid);if(!s)continue;
      const o=lama.get(s.kelas+"|"+keyS(s));if(o&&o.nilai!=null)timpa++;
      items.push({id:o?o.id:["n",slug(s.kelas),slug(S.mp),T.cid,slug(keyS(s))].join("_"),
        d:{kelas:s.kelas,mapel:S.mp,jenis:T.jenis,tp:T.tp,nis:s.nis||"",nama:s.nama,nilai:hitung(r,kun).s}});pakai.add(r)}
    if(!items.length)return;
    if(timpa&&!confirm(timpa+" siswa sudah punya nilai "+T.k+". Timpa dengan hasil pindai?"))return;
    const b=$("lsv");if(b)b.disabled=true;
    try{await c.tulis("nilai",items,(a,n)=>{if($("lsv"))$("lsv").textContent="Menyimpan "+a+"/"+n+"…"});
      S.hasil=S.hasil.filter(r=>!pakai.has(r));toast("✓ "+items.length+" nilai "+T.k+" tersimpan ke Input Nilai");rHasil()}
    catch(e){toast("Gagal menyimpan: "+e.message,true);rHasil()}}

  function rHasil(){
    const box=$("hs");if(!box)return;
    if(!S.hasil.length){box.innerHTML="";return}
    const sis=siswaKelas(),kun=kunciArr(),{cnt,siap}=siapSimpan();
    const opsiSiswa=sid=>`<option value="">— pilih siswa —</option>`+sis.map((s,i)=>`<option value="${esc(s.id)}" ${s.id===sid?"selected":""}>${i+1}. ${esc(s.nama)}${S.kls.length>1?" ("+esc(s.kelas)+")":""}</option>`).join("");
    box.innerHTML=`<div class="card"><div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;justify-content:space-between">
      <b>Hasil pindai (${S.hasil.length})</b><div style="display:flex;gap:8px"><button class="s sm" data-a="clr">Kosongkan</button><button id="lsv" data-a="sv" ${siap.length?"":"disabled"}>Simpan ${siap.length} nilai ke ${esc(S.tj)}</button></div></div>
      ${S.hasil.map((r,i)=>{
        if(r.err)return `<div class="row"><div class="n"><b>${esc(r.nama)}</b><small class="err">${esc(r.err)}</small></div><button class="d" data-a="del" data-i="${i}">Buang</button></div>`;
        const h=hitung(r,kun),dup=r.sid&&cnt.get(r.sid)>1;
        return `<div style="border-top:1px solid var(--bd);padding:10px 0"><div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">
          <img src="${r.thumb}" alt="" style="width:56px;height:74px;object-fit:cover;border-radius:8px">
          <div style="flex:1;min-width:180px"><select data-i="${i}" data-w="sid">${opsiSiswa(r.sid)}</select>
            <div class="msg">${r.absen?"No. Absen terbaca: "+r.absen:"No. Absen tidak terbaca, pilih siswa manual"} · Benar ${h.b} · Salah ${kun.length-h.b-h.k-h.g} · Kosong ${h.k} · Ganda ${h.g}</div>
            ${dup?'<div class="msg err">⚠ Siswa ini dipilih di lebih dari satu lembar.</div>':""}${!r.sid?'<div class="msg err">Belum ada siswa dipilih.</div>':""}</div>
          <div style="text-align:center"><b style="font-size:1.5rem">${h.s}</b><div class="msg" style="margin:0">skor</div></div>
          <div style="display:flex;gap:6px"><button class="s sm" data-a="rin" data-i="${i}">Rincian</button><button class="d" data-a="del" data-i="${i}">Buang</button></div></div>
          ${r.buka?`<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(88px,1fr));gap:6px;margin-top:8px">${kun.map((a,q)=>{const j=r.jwb[q];
            return `<div><label>${q+1} (kunci ${HURUF[a]||"?"})</label><select data-i="${i}" data-q="${q}" style="${j===a?"border-color:var(--ok)":"border-color:var(--bad)"}"><option value="-1" ${j===-1?"selected":""}>–</option>${HURUF.slice(0,S.opsi).map((hh,o)=>`<option value="${o}" ${j===o?"selected":""}>${hh}</option>`).join("")}${j===-2?'<option value="-2" selected>ganda</option>':""}</select></div>`}).join("")}</div>`:""}</div>`}).join("")}
      <p class="msg">Periksa nama dan skor sebelum menyimpan. Buka Rincian untuk membetulkan jawaban yang salah terbaca.</p></div>`;
    box.onchange=e=>{const t=e.target,i=+t.dataset.i,r=S.hasil[i];if(!r)return;
      if(t.dataset.w==="sid")r.sid=t.value;else if(t.dataset.q!==undefined)r.jwb[+t.dataset.q]=+t.value;else return;rHasil()};
    box.onclick=e=>{const b=e.target.closest("[data-a]");if(!b)return;const a=b.dataset.a,i=+b.dataset.i;
      if(a==="rin")S.hasil[i].buka=!S.hasil[i].buka;else if(a==="del")S.hasil.splice(i,1);else if(a==="clr")S.hasil=[];else if(a==="sv"){simpan();return}
      rHasil()}}

  function status(){
    const el=$("lst");if(!el)return;
    const k=kunciArr(),ok=kunciOk(),bad=k.some(x=>x<0||x>=S.opsi);
    el.className="msg "+(ok?"okc":"err");
    el.textContent=ok?`✓ Kunci lengkap (${S.n} soal)`:`Kunci ${k.length}/${S.n} huruf`+(bad?" · ada huruf di luar pilihan jawaban":"");
    const total=siswaKelas().length,siap=!!(S.kls.length&&S.mp&&ok&&total<=99);["lcam","lc2"].forEach(i=>{$(i).disabled=!siap});$("lp").disabled=!(S.kls.length&&S.mp);if(total>99){el.className="msg err";el.textContent="Total siswa "+total+" melebihi 99. No. Absen hanya 2 digit, kurangi kelas yang dipilih."}}

  /* ---------- scan langsung dengan kamera (gaya scanner) ----------
     Lembar terbaca otomatis begitu masuk bingkai. Hasil (nama, skor, jawaban)
     tampil di jendela: OK menyimpan ke Input Nilai, Ulangi scan membatalkan
     dan kamera menunggu lembar berikutnya. */
  async function kamera(){
    if(!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia){toast("Kamera tidak tersedia. Buka aplikasi lewat https.",true);return}
    const T=TUJUAN.find(x=>x.k===S.tj),kun=kunciArr(),sis=siswaKelas();
    let stream;
    try{stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:"environment"},width:{ideal:1920},height:{ideal:1080}},audio:false})}
    catch(e){toast("Kamera tidak bisa dibuka: "+(e.message||e.name),true);return}
    const ov=document.createElement("div");
    ov.style.cssText="position:fixed;inset:0;z-index:100;background:#000;display:flex;flex-direction:column";
    ov.innerHTML=`<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;color:#fff;padding:10px 14px;padding-top:calc(10px + env(safe-area-inset-top,0px))">
      <div><b>Scan ${esc(T.k)} · ${esc(S.mp)}</b><div id="ks" style="font-size:.8rem;opacity:.85"></div></div>
      <button class="d" id="kx">Selesai</button></div>
      <video playsinline muted autoplay style="flex:1;min-height:0;width:100%;object-fit:contain;background:#000"></video>
      <div id="kp" style="background:var(--card);color:var(--tx);border-radius:16px 16px 0 0;padding:14px 14px calc(14px + env(safe-area-inset-bottom,0px));max-height:55vh;overflow:auto"></div>`;
    document.body.appendChild(ov);
    const video=ov.querySelector("video"),panel=ov.querySelector("#kp"),head=ov.querySelector("#ks"),cv=document.createElement("canvas");
    // Jendela hasil scan (modal) di atas tampilan kamera
    const mo=document.createElement("div");
    mo.style.cssText="position:absolute;inset:0;z-index:5;display:none;align-items:center;justify-content:center;padding:14px;background:rgba(0,0,0,.65)";
    ov.appendChild(mo);
    const tutupModal=()=>{mo.style.display="none";mo.innerHTML=""};
    video.srcObject=stream;video.play().catch(()=>{});
    let jalan=true,beku=null,last="",cnt=0,kosong=0,ab={absen:null,key:""},simpanN=0;const sudah=new Set();
    const TIP="Arahkan kamera ke lembar jawaban. Seluruh kertas dan 4 kotak hitam harus terlihat, posisi tegak.";
    const info=t=>{panel.innerHTML=`<div class="msg" style="margin:0;text-align:center">${t}</div>`};
    const kepala=()=>{head.textContent="Kelas "+kelasTeks()+" · "+simpanN+" siswa tersimpan"};
    const tutup=()=>{jalan=false;stream.getTracks().forEach(t=>t.stop());ov.remove()};
    ov.querySelector("#kx").onclick=tutup;
    const lamaNilai=s=>c.nilai().find(n=>n.kelas===s.kelas&&n.mapel===S.mp&&n.jenis===T.jenis&&(n.tp||"")===T.tp&&keyS(n)===keyS(s));

    // Simpan nilai satu siswa, lalu tandai lembar ini sudah diproses.
    async function simpanSiswa(s,h){
      const o=lamaNilai(s);
      await c.tulis("nilai",[{id:o?o.id:["n",slug(s.kelas),slug(S.mp),T.cid,slug(keyS(s))].join("_"),
        d:{kelas:s.kelas,mapel:S.mp,jenis:T.jenis,tp:T.tp,nis:s.nis||"",nama:s.nama,nilai:h.s}}]);
      simpanN++;sudah.add(s.id);ab={absen:beku.absen,key:beku.absen+"|"+beku.jwb.join(",")}}
    function selesai(s,h){
      tutupModal();beku=null;last="";cnt=0;kosong=0;kepala();
      info("✓ <b>"+esc(s.nama)+"</b> disimpan · skor "+h.s+". Scan lembar berikutnya.")}
    function tampil(){
      const s=sis.find(x=>x.id===beku.sid),h=hitung(beku,kun),lama=s&&lamaNilai(s);
      mo.style.display="flex";
      mo.innerHTML=`<div style="background:var(--card);color:var(--tx);border-radius:16px;padding:16px;width:100%;max-width:440px;max-height:90vh;overflow:auto">
        <div class="msg" style="font-weight:800;letter-spacing:1px;margin:0 0 8px">HASIL SCAN</div>
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px">
        <div><div style="font-size:1.15rem;font-weight:700">${s?esc(s.nama):"Siswa tidak dikenali"}</div>
          <div class="msg" style="margin:0">Kelas ${esc(s?s.kelas:kelasTeks())} · No. Absen ${beku.absen??"?"}</div></div>
        <div style="text-align:center"><b style="font-size:2rem;line-height:1">${h.s}</b><div class="msg" style="margin:0">skor</div></div></div>
        <div class="msg">Benar ${h.b} · Salah ${kun.length-h.b-h.k-h.g} · Kosong ${h.k} · Ganda ${h.g}</div>
        ${lama?`<div class="msg err">Nilai ${esc(T.k)} lama (${lama.nilai}) akan ditimpa.</div>`:""}
        ${s&&sudah.has(s.id)?'<div class="msg err">Siswa ini sudah disimpan di sesi ini.</div>':""}
        <label style="margin-top:6px">${s?"Bukan siswa ini? Pilih manual":"No. Absen tidak terbaca, pilih siswa"}</label>
        <select id="kss"><option value="">— pilih siswa —</option>${sis.map((x,i)=>`<option value="${esc(x.id)}" ${x.id===beku.sid?"selected":""}>${i+1}. ${esc(x.nama)}${S.kls.length>1?" ("+esc(x.kelas)+")":""}</option>`).join("")}</select>
        <div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:8px">${kun.map((a,q)=>{const j=beku.jwb[q],ok=j===a,tx=j>=0?HURUF[j]:j===-2?"ganda":"–";
          return `<span style="font-size:.72rem;padding:2px 6px;border-radius:6px;background:var(${ok?"--okbg":"--badbg"});color:var(${ok?"--ok":"--bad"})">${q+1} ${tx}${ok?"":" ("+HURUF[a]+")"}</span>`}).join("")}</div>
        <div class="msg">Merah = salah, huruf dalam kurung = kunci.</div>
        <div style="display:flex;gap:8px;margin-top:8px"><button class="s" id="kul" style="flex:1">Ulangi scan</button><button id="kok" style="flex:2" ${s?"":"disabled"}>OK, simpan ke ${esc(T.k)}</button></div></div>`;
      mo.querySelector("#kss").onchange=e=>{beku.sid=e.target.value;tampil()};
      mo.querySelector("#kul").onclick=()=>{tutupModal();beku=null;last="";cnt=0;info(TIP)};
      mo.querySelector("#kok").onclick=async()=>{
        const b=mo.querySelector("#kok");b.disabled=true;b.textContent="Menyimpan…";
        try{await simpanSiswa(s,h)}
        catch(e){mo.firstChild.insertAdjacentHTML("afterbegin",'<div class="msg err">Gagal menyimpan: '+esc(e.message)+"</div>");b.disabled=false;b.textContent="OK, simpan ke "+T.k;return}
        selesai(s,h)}}

    async function tick(){
      if(!jalan)return;
      try{
        if(!beku&&video.videoWidth){
          const sc=Math.min(1,SCAN_LEBAR/Math.max(video.videoWidth,video.videoHeight));
          cv.width=Math.round(video.videoWidth*sc);cv.height=Math.round(video.videoHeight*sc);
          cv.getContext("2d",{willReadFrequently:true}).drawImage(video,0,0,cv.width,cv.height);
          const r=analisis(olahCanvas(cv),S.n,S.opsi);
          if(!r){last="";cnt=0;if(++kosong>=4)ab={absen:null,key:""};info(TIP)}
          else{kosong=0;const key=r.absen+"|"+r.jwb.join(",");
            if((ab.absen!=null&&r.absen===ab.absen)||key===ab.key)info("Lembar ini sudah disimpan. Ganti dengan lembar berikutnya.");
            else{if(key===last)cnt++;else{last=key;cnt=1}
              if(cnt>=SCAN_STABIL){
                beku={...r,sid:(sis[r.absen-1]||{}).id||""};
                if(navigator.vibrate)navigator.vibrate(60);
                tampil()}
              else info("Lembar terdeteksi, membaca…")}}}
      }catch(e){info("Gagal membaca: "+esc(e.message||e))}
      setTimeout(tick,SCAN_JEDA)}
    kepala();info(TIP);
    tick()}

  return function rLjk(){
    const ks=c.kelasList(),mps=[...new Set([...(c.daftarMapel||[]),...c.nilai().map(n=>n.mapel).filter(Boolean).sort()])];
    if(!S.init){S.init=1;const s=c.st();S.kls=s.kl?[s.kl]:[];S.mp=s.mp||"";if(S.mp)muatKunci()}
    const sis=siswaKelas();
    $("view").innerHTML=`<div class="card"><p class="t">📷 Koreksi LJK</p>
    <label>Kelas (boleh pilih lebih dari satu, mis. VII A dan VII B sekaligus)</label>
    <div id="lkb" style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px">${ks.map(k=>`<label style="display:flex;align-items:center;gap:6px;margin:0;padding:6px 10px;border:1px solid var(--bd);border-radius:10px;font-size:.85rem;color:var(--tx);cursor:pointer"><input type="checkbox" value="${esc(k)}" ${S.kls.includes(k)?"checked":""} style="width:auto;padding:0">${esc(k)}</label>`).join("")||'<span class="msg">Belum ada siswa. Impor dulu di Data Siswa.</span>'}${ks.length>1?'<button class="s sm" id="lka">Pilih semua</button>':""}</div>
    <div class="g2">
      <div><label>Mata pelajaran</label><input id="lm" list="lml" value="${esc(S.mp)}" placeholder="Matematika"><datalist id="lml">${mps.map(m=>`<option value="${esc(m)}">`).join("")}</datalist></div>
      <div><label>Simpan sebagai nilai</label><select id="lt">${TUJUAN.map(t=>`<option value="${t.k}" ${t.k===S.tj?"selected":""}>${esc(t.lbl)}</option>`).join("")}</select></div></div>
    <div class="g2" style="margin-top:8px">
      <div><label>Jumlah soal (maks. 50)</label><input id="ln" type="number" min="1" max="50" value="${S.n}"></div>
      <div><label>Pilihan jawaban</label><select id="lo"><option value="4" ${S.opsi===4?"selected":""}>A – D</option><option value="5" ${S.opsi===5?"selected":""}>A – E</option></select></div></div>
    <label style="margin-top:8px">Kunci jawaban (huruf berurutan, contoh: ABCDDABC…)</label>
    <textarea id="lkc" rows="2">${esc(S.kunci)}</textarea><div id="lst" class="msg"></div>
    <div style="margin-top:8px"><button class="s" id="lp">🖨 Cetak LJK kosong</button></div>
    <details style="margin-top:8px"><summary class="msg">Daftar No. Absen ${esc(kelasTeks())} (${sis.length} siswa)</summary>
      <div class="msg">${sis.map((s,i)=>`${i+1}. ${esc(s.nama)}${S.kls.length>1?" ("+esc(s.kelas)+")":""}`).join("<br>")||"Pilih kelas dulu."}<br><br>Nomor mengikuti urutan kelas lalu nama A–Z. Bila siswa ditambah atau dihapus, nomor bergeser; cetak ulang daftar ini.</div></details></div>
    <div class="card"><p class="t">Pindai lembar jawaban</p>
      <p class="msg" style="margin:0 0 8px">Tekan Scan kamera, lalu arahkan ke lembar jawaban (posisi tegak, seluruh kertas dan 4 kotak hitam terlihat, cahaya merata). Lembar dibaca otomatis, lalu hasilnya muncul di jendela: tekan OK untuk menyimpan, atau Ulangi scan bila ingin memindai ulang.</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap"><button id="lcam">🎥 Scan dengan kamera</button><button class="s" id="lc2">🖨 Pilih hasil scan printer (PDF / foto)</button></div>
      <input type="file" id="lf2" accept="image/*,application/pdf,.pdf" multiple class="hide">
      <div id="lps" class="msg"></div></div><div id="hs"></div>`;
    const reset=()=>{if(S.hasil.length){S.hasil=[];toast("Hasil pindai dikosongkan karena pengaturan berubah")}};
    $("lkb").onchange=e=>{if(e.target.type!=="checkbox")return;S.kls=[...$("lkb").querySelectorAll("input:checked")].map(i=>i.value);reset();rLjk()};
    const ka=$("lka");if(ka)ka.onclick=()=>{S.kls=[...ks];reset();rLjk()};
    $("lm").onchange=e=>{S.mp=e.target.value.trim();muatKunci();reset();rLjk()};
    $("lt").onchange=e=>{S.tj=e.target.value;muatKunci();reset();rLjk()};
    $("ln").onchange=e=>{S.n=Math.max(1,Math.min(50,parseInt(e.target.value,10)||20));simpanKunci();reset();rLjk()};
    $("lo").onchange=e=>{S.opsi=+e.target.value;simpanKunci();reset();rLjk()};
    $("lkc").oninput=e=>{S.kunci=e.target.value;simpanKunci();status();rHasil()};
    $("lp").onclick=cetak;
    $("lcam").onclick=kamera;$("lc2").onclick=()=>$("lf2").click();
    ["lf2"].forEach(id=>$(id).onchange=e=>{const f=[...e.target.files];e.target.value="";if(f.length)proses(f)});
    status();rHasil()}
}