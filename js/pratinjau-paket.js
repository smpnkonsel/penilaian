/* Pratinjau satu paket Bank Soal dalam jendela (dipakai halaman Remedial) */

const GAYA = `
.pp-modal{position:fixed;inset:0;z-index:3000;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;padding:12px}
.pp-box{background:var(--panel,var(--card,#fff));color:inherit;width:min(820px,100%);max-height:88vh;display:flex;flex-direction:column;border-radius:16px;padding:16px 18px;box-shadow:0 10px 40px rgba(0,0,0,.35)}
.pp-head{display:flex;justify-content:space-between;align-items:center;gap:12px}
.pp-head button{padding:8px 14px;border-radius:10px;border:1px solid rgba(128,128,128,.45);background:transparent;color:inherit;font:inherit;cursor:pointer}
.pp-isi{margin-top:12px;overflow:auto;flex:1;min-height:0}
.pp-box .prev-sum{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 14px}
.pp-box .chip{display:inline-flex;padding:5px 12px;border-radius:99px;font-size:12px;font-weight:700;border:1px solid rgba(128,128,128,.4)}
.pp-box .chip.ok{color:#1e8e4e;border-color:#1e8e4e}
.pp-box .chip.warn{color:#c27c0e;border-color:#c27c0e}
.pp-box .q{position:relative;padding:14px 14px 14px 56px;margin-bottom:12px;border:1px solid rgba(128,128,128,.3);border-radius:12px;overflow-wrap:anywhere}
.pp-box .q .qn{position:absolute;left:12px;top:14px;width:32px;height:32px;border-radius:50%;display:grid;place-items:center;font-weight:700;font-size:13px;border:1px solid rgba(128,128,128,.4)}
.pp-box .q ol{list-style:none;margin:10px 0 0;padding:0;display:grid;grid-template-columns:1fr 1fr;gap:6px 14px}
.pp-box .q ol li{padding:4px 8px;border-radius:8px}
.pp-box .q ol li.ok{background:rgba(30,142,78,.14);color:#1e8e4e;font-weight:700}
.pp-box .q img{max-width:min(240px,100%);height:auto;border-radius:8px}
.pp-box .kunci{margin-top:10px;padding:8px 12px;border-radius:10px;font-size:13px;background:rgba(128,128,128,.1)}
.pp-box .kunci b.huruf{display:inline-grid;place-items:center;min-width:26px;height:26px;padding:0 6px;border-radius:50%;border:1px solid currentColor;margin-left:6px}
.pp-box .kunci.kosong{color:#c0392b}
@media(max-width:600px){.pp-box .q{padding:12px}.pp-box .q .qn{position:static;margin-bottom:8px}.pp-box .q ol{grid-template-columns:1fr}}
`;

const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ESC[c]);

function pasangGaya() {
  if (document.getElementById("pp-gaya")) return;
  const s = document.createElement("style");
  s.id = "pp-gaya";
  s.textContent = GAYA;
  document.head.appendChild(s);
}

function tutup() {
  document.getElementById("ppModal")?.remove();
  document.body.style.overflow = "";
}

function buka(judul) {
  tutup();
  pasangGaya();

  const m = document.createElement("div");
  m.id = "ppModal";
  m.className = "pp-modal";
  m.innerHTML = `
    <div class="pp-box" role="dialog" aria-modal="true">
      <div class="pp-head">
        <b style="min-width:0;overflow-wrap:anywhere">${esc(judul)}</b>
        <button type="button" id="ppTutup" aria-label="Tutup">✕</button>
      </div>
      <div class="pp-isi" id="ppIsi"></div>
    </div>`;
  document.body.appendChild(m);
  document.body.style.overflow = "hidden";

  m.addEventListener("click", e => { if (e.target === m) tutup(); });
  m.querySelector("#ppTutup").onclick = tutup;
  return m.querySelector("#ppIsi");
}

function muatMammoth() {
  if (typeof mammoth !== "undefined") return Promise.resolve();
  return new Promise((ok, gagal) => {
    const s = document.createElement("script");
    s.src = "https://cdnjs.cloudflare.com/ajax/libs/mammoth/1.6.0/mammoth.browser.min.js";
    s.onload = ok;
    s.onerror = () => gagal(new Error("Library Mammoth gagal dimuat."));
    document.head.appendChild(s);
  });
}

export async function lihatPaket(p) {
  const box = buka(p ? (p.jenis ? p.jenis + " " : "") + (p.nama || "Paket soal") : "Paket soal");

  if (!p) {
    box.textContent = "Paket soal tidak ditemukan.";
    return;
  }

  const idFile = encodeURIComponent(p.file);
  box.textContent = "Memuat soal...";

  try {
    const [storage, parser, pratinjau] = await Promise.all([
      import("./storage.js"), import("./parser.js"), import("./pratinjau.js")
    ]);

    await muatMammoth();
    const buffer = await storage.ambilDokumen(p);
    const hasil = await mammoth.convertToHtml({ arrayBuffer: buffer });
    const qs = parser.parseSoalBaru(hasil.value);
    if (!qs.length) throw new Error("Tidak ada soal yang terbaca.");

    box.innerHTML = pratinjau.htmlSoal(qs);
    box.scrollTop = 0;
  } catch (e) {
    console.info("Pratinjau parsing tidak tersedia, memakai pratinjau Drive:", e);
    box.innerHTML =
      `<iframe src="https://drive.google.com/file/d/${idFile}/preview"
               style="width:100%;height:68vh;border:0;border-radius:10px"></iframe>
       <p style="margin:10px 0 0;font-size:13px">
         <a href="https://drive.google.com/file/d/${idFile}/view" target="_blank" rel="noopener">Buka di tab baru</a>
       </p>`;
  }
}