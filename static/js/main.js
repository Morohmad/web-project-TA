// ELEMENT REFERENCES
const provinsiSelect   = document.getElementById("provinsi-select");
const bandaraSelect    = document.getElementById("bandara-select");
const modeSelect       = document.getElementById("mode-select");
const btnTampilkan     = document.getElementById("btn-tampilkan");

const clusterCanvas    = document.getElementById("clusterChart");
const ctx              = clusterCanvas ? clusterCanvas.getContext("2d") : null;

const formTambah       = document.getElementById("form-tambah");
const fileInput        = document.getElementById("file-input");
const tabelBody        = document.querySelector("#tabel-hasil tbody");

const pcaCanvas        = document.getElementById("pcaChart");
const pcaCtx           = pcaCanvas ? pcaCanvas.getContext("2d") : null;

const clusterBarCanvas = document.getElementById("clusterBarChart");
const clusterBarCtx    = clusterBarCanvas ? clusterBarCanvas.getContext("2d") : null;

const btnReset         = document.getElementById("btn-reset");
const btnDlCluster     = document.getElementById("btn-dl-cluster");
const btnDlTransition  = document.getElementById("btn-dl-transition");

const btnPrev          = document.getElementById("btn-prev");
const btnNext          = document.getElementById("btn-next");
const pageInfo         = document.getElementById("page-info");

const pcaExplainEl   = document.getElementById("pca-explain");
const barExplainEl   = document.getElementById("bar-explain");
const lineExplainEl  = document.getElementById("line-explain");
const tableExplainEl = document.getElementById("table-explain");

// GLOBAL STATE
let chart = null;
let pcaChart = null;
let clusterBarChart = null;

let latestResults = [];
let currentPage = 1;
const PAGE_SIZE = 10;

// CLUSTER CONFIG
const kodeToLabel = { 1: "Rendah", 0: "Menengah", 2: "Tinggi" };
const visualMapping = { 1: 0, 0: 1, 2: 2 };
const reverseMapping = { 0: 1, 1: 0, 2: 2 };

const clusterOrder = [1, 0, 2];
const clusterLabels = clusterOrder.map(k => `${k} - ${kodeToLabel[k]}`);

const CLUSTER_COLORS = {
  1: "#fde725",
  0: "#21918c",
  2: "#440154"
};

// HELPERS
function normalizeText(text) {
  return String(text ?? "").trim().toLowerCase();
}

function toClusterNumber(v) {
  if (v === null || v === undefined) return null;

  const s = normalizeText(v);
  if (s === "rendah" || s === "kecil") return 1;
  if (s === "menengah") return 0;
  if (s === "tinggi" || s === "besar") return 2;

  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function toYearNumber(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function setDisabled(el, disabled) {
  if (!el) return;
  el.disabled = !!disabled;
  el.style.opacity = disabled ? "0.75" : "1";
  el.style.pointerEvents = disabled ? "none" : "auto";
}

async function safeJson(res) {
  const text = await res.text();
  try { return JSON.parse(text); }
  catch { return { error: "Respon server bukan JSON.", raw: text }; }
}

function destroyMainChart() {
  if (chart) { chart.destroy(); chart = null; }
}
function destroyPca() {
  if (pcaChart) { pcaChart.destroy(); pcaChart = null; }
}
function destroyClusterBar() {
  if (clusterBarChart) { clusterBarChart.destroy(); clusterBarChart = null; }
}

// EXPLANATION HELPERS
function setExplain(el, html) {
  if (!el) return;
  if (!html) {
    el.style.display = "none";
    el.innerHTML = "";
    return;
  }
  el.innerHTML = html;
  el.style.display = "block";
}

function clearAllExplanations() {
  setExplain(pcaExplainEl, "");
  setExplain(barExplainEl, "");
  setExplain(lineExplainEl, "");
  setExplain(tableExplainEl, "");
}

function fmtInt(n) {
  const x = Number(n);
  if (!Number.isFinite(x)) return "-";
  return x.toLocaleString("id-ID");
}

function uniqueCount(arr) {
  return new Set((arr || []).filter(v => v !== null && v !== undefined && String(v).trim() !== "")).size;
}

function getYearRange(results) {
  const years = (results || [])
    .map(r => toYearNumber(r.tahun))
    .filter(y => Number.isFinite(y));
  if (years.length === 0) return { min: null, max: null };
  return { min: Math.min(...years), max: Math.max(...years) };
}

function countClusters(results) {
  const counts = { 1: 0, 0: 0, 2: 0 };
  (results || []).forEach(r => {
    const c = toClusterNumber(r.kode_cluster);
    if (counts[c] !== undefined) counts[c] += 1;
  });
  return counts;
}

function dominantCluster(counts) {
  let bestK = null, bestV = -1;
  clusterOrder.forEach(k => {
    if ((counts[k] ?? 0) > bestV) { bestV = counts[k]; bestK = k; }
  });
  return { cluster: bestK, count: bestV };
}

function transitionsCount(series) {
  if (!Array.isArray(series) || series.length <= 1) return 0;
  let changes = 0;
  for (let i = 1; i < series.length; i++) {
    if (series[i].cluster !== series[i-1].cluster) changes++;
  }
  return changes;
}

function buildExplainAfterPredict(results) {
  const totalRows = (results || []).length;
  const totalProv = uniqueCount((results || []).map(r => r.provinsi));
  const totalBand = uniqueCount((results || []).map(r => r.nama_bandara));
  const yr = getYearRange(results);

  const counts = countClusters(results);
  const dom = dominantCluster(counts);
  const domLabel = dom.cluster !== null ? `${dom.cluster} (${kodeToLabel[dom.cluster] || "-"})` : "-";

  setExplain(tableExplainEl, `
    <b>Penjelasan Tabel : </b>
      Tabel menampilkan data dari file input yang telah diproses dan dilengkapi 
    dengan hasil pengelompokan klaster.
    <br/><br/>
    Secara keseluruhan terdapat <b>${fmtInt(totalRows)}</b> baris data, yang mencakup 
    <b>${fmtInt(totalBand)}</b> bandara di <b>${fmtInt(totalProv)}</b> provinsi 
    ${yr.min !== null ? `dengan periode tahun <b>${yr.min}–${yr.max}</b>.` : "."}
    <ul>
      <li><b>Kode Klaster</b>: 1 = Rendah, 0 = Menengah, 2 = Tinggi.</li>
    </ul>
  `);

  setExplain(barExplainEl, `
    <b>Grafik Distribusi Klaster : </b>
      Grafik memperlihatkan jumlah data pada masing-masing klaster berdasarkan hasil pengelompokan.
    <br/><br/>
    Klaster yang paling dominan adalah <b>${domLabel}</b> dengan total 
    <b>${fmtInt(dom.count)}</b> data.
    <ul>
      <li>Klaster 1 (Rendah): <b>${fmtInt(counts[1])}</b></li>
      <li>Klaster 0 (Menengah): <b>${fmtInt(counts[0])}</b></li>
      <li>Klaster 2 (Tinggi): <b>${fmtInt(counts[2])}</b></li>
    </ul>
  `);

const pcaPoints = (results || [])
  .filter(r => r.pc1 !== null && r.pc2 !== null && !isNaN(r.pc1) && !isNaN(r.pc2))
  .length;

  setExplain(pcaExplainEl, `
    <b>Grafik Sebaran (PCA) : </b>
    
      Grafik ini menampilkan sebaran bandara berdasarkan kemiripan karakteristik lalu lintas angkutan udara. 
    Setiap titik merepresentasikan satu bandara, sedangkan perbedaan warna menunjukkan hasil pengelompokan klaster 
    (1 = Kuning, 0 = Tosca, 2 = Ungu).
    ${pcaPoints > 0 ? `<br/>Total titik yang berhasil divisualisasikan sebanyak <b>${fmtInt(pcaPoints)}</b>.` : ""}
  `);
}

function buildExplainLineChart_PerBandara(prov, band, cleanedSeries) {
  const yrMin = cleanedSeries?.[0]?.tahun ?? null;
  const yrMax = cleanedSeries?.[cleanedSeries.length - 1]?.tahun ?? null;
  const changes = transitionsCount(cleanedSeries);

  const rank = { 1: 1, 0: 2, 2: 3 };

  let up = 0, down = 0;
  for (let i = 1; i < cleanedSeries.length; i++) {
    const prev = rank[cleanedSeries[i-1].cluster];
    const cur  = rank[cleanedSeries[i].cluster];
    if (cur > prev) up++;
    else if (cur < prev) down++;
  }

  setExplain(lineExplainEl, `
    <b>Grafik Perubahan Klaster — Per Bandara</b>
    <br/>
    Grafik memperlihatkan dinamika perubahan klaster pada <b>${band}</b> 
    di <b>${prov}</b> 
    ${yrMin !== null ? `selama periode <b>${yrMin}–${yrMax}</b>.` : "."}
    <br/><br/>
    <ul>
      <li>Total perpindahan klaster: <b>${fmtInt(changes)}</b> kali</li>
      <li>Peningkatan klaster: <b>${fmtInt(up)}</b> kali</li>
      <li>Penurunan klaster: <b>${fmtInt(down)}</b> kali</li>
    </ul>
  `);
}

function buildExplainLineChart_AllBandara(prov, datasets, labels) {
  const totalSeries = (datasets || []).length;
  const yrMin = labels?.[0] ?? null;
  const yrMax = labels?.[labels.length - 1] ?? null;

  let stable = 0, changed = 0;
  let mostChangedName = null;
  let mostChangedVal = -1;

  (datasets || []).forEach(ds => {
    const series = (ds.data || []).filter(v => v !== null && v !== undefined);
    if (series.length <= 1) return;

    let ch = 0;
    for (let i = 1; i < series.length; i++) {
      if (series[i] !== series[i-1]) ch++;
    }

    if (ch === 0) stable++;
    else changed++;

    if (ch > mostChangedVal) {
      mostChangedVal = ch;
      mostChangedName = ds.label || null;
    }
  });

  setExplain(lineExplainEl, `
    <b>Grafik Pola Klaster — Semua Bandara di Provinsi</b>
    <br/>
    Setiap garis pada grafik ini merepresentasikan satu bandara di provinsi 
    <b>${prov}</b>.
    ${yrMin !== null ? `<br/>Data ditampilkan untuk periode <b>${yrMin}–${yrMax}</b>.` : ""}
    <br/><br/>
    <ul>
      <li>Jumlah bandara yang ditampilkan: <b>${fmtInt(totalSeries)}</b></li>
      <li>Bandara dengan klaster stabil: <b>${fmtInt(stable)}</b></li>
      <li>Bandara yang mengalami perpindahan klaster: <b>${fmtInt(changed)}</b></li>
      ${mostChangedName ? `<li>Bandara dengan perubahan paling signifikan: <b>${mostChangedName}</b></li>` : ""}
    </ul>
  `);
  }

function clearSection1Outputs() {
  latestResults = [];
  currentPage = 1;
  if (tabelBody) tabelBody.innerHTML = "";
  if (pageInfo) pageInfo.textContent = "1 / 1";
  destroyPca();
  destroyClusterBar();
  clearAllExplanations();
}

function resetBandaraSelect() {
  if (!bandaraSelect) return;
  bandaraSelect.innerHTML = "<option value=''>-- Pilih Bandara --</option>";
}

async function refreshProvinsi(keepSelected = true) {
  if (!provinsiSelect) return;
  const prev = keepSelected ? provinsiSelect.value : "";
  const res = await fetch("/api/provinsi");
  const data = await safeJson(res);

  provinsiSelect.innerHTML = "<option value=''>-- Pilih Provinsi --</option>";
  if (Array.isArray(data)) {
    data.forEach(p => {
      const opt = document.createElement("option");
      opt.value = p; opt.textContent = p;
      provinsiSelect.appendChild(opt);
    });
  }
  if (prev && Array.from(provinsiSelect.options).some(o => o.value === prev)) {
    provinsiSelect.value = prev;
  }
}

async function refreshBandaraForProvinsi(prov) {
  resetBandaraSelect();
  destroyMainChart();
  if (!prov) return;
  const res = await fetch(`/api/bandara?provinsi=${encodeURIComponent(prov)}`);
  const data = await safeJson(res);
  if (data.error) { alert(data.error); return; }
  if (!Array.isArray(data)) return;

  data.forEach(b => {
    const opt = document.createElement("option");
    opt.value = b; opt.textContent = b;
    bandaraSelect.appendChild(opt);
  });
}

async function afterCacheChanged() {
  await refreshProvinsi(true);
  const prov = provinsiSelect ? provinsiSelect.value : "";
  if (prov) await refreshBandaraForProvinsi(prov);
  destroyMainChart();
}

refreshProvinsi(false);

if (provinsiSelect) {
  provinsiSelect.addEventListener("change", async () => {
    await refreshBandaraForProvinsi(provinsiSelect.value);
  });
}
if (bandaraSelect) {
  bandaraSelect.addEventListener("change", () => destroyMainChart());
}

// PCA SCATTER - REVISI TOOLTIP
function renderPca(results) {
  if (!pcaCtx) return;
  destroyPca();

  const points = (results || [])
    .filter(r => r.pc1 !== null && r.pc2 !== null && !isNaN(r.pc1) && !isNaN(r.pc2))
    .map(r => ({
      x: Number(r.pc1), y: Number(r.pc2),
      bandara: r.nama_bandara, tahun: r.tahun,
      cluster: toClusterNumber(r.kode_cluster)
    }))
    .filter(p => Number.isFinite(p.x) && Number.isFinite(p.y) && p.cluster !== null);

  if (points.length === 0) return;

  pcaChart = new Chart(pcaCtx, {
    type: "scatter",
    data: {
      datasets: [{
        data: points,
        pointBackgroundColor: c => CLUSTER_COLORS[c.raw.cluster] || "#6b7280",
        pointRadius: 6
      }]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: (context) => {
              const d = context.raw;
              const kategori = kodeToLabel[d.cluster] || d.cluster;
              return `cluster ${d.cluster} ${d.bandara} kategori (${kategori})`;
            }
          }
        }
      },
      scales: {
        x: { title: { display: true, text: "PC 1" } },
        y: { title: { display: true, text: "PC 2" } }
      }
    }
  });
}

// BARPLOT DISTRIBUSI
function renderClusterBar(results) {
  if (!clusterBarCtx) return;
  destroyClusterBar();

  const counts = countClusters(results);

  clusterBarChart = new Chart(clusterBarCtx, {
    type: "bar",
    data: {
      labels: clusterLabels,
      datasets: [{
        label: "Jumlah Baris",
        data: clusterOrder.map(k => counts[k]),
        backgroundColor: clusterOrder.map(k => CLUSTER_COLORS[k])
      }]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: { y: { beginAtZero: true, ticks: { precision: 0 } } }
    }
  });
}

// TABLE + PAGINATION
function totalPages() {
  return Math.max(1, Math.ceil((latestResults?.length || 0) / PAGE_SIZE));
}

function updatePager() {
  const tp = totalPages();
  if (pageInfo) pageInfo.textContent = `${currentPage} / ${tp}`;
  setDisabled(btnPrev, currentPage <= 1);
  setDisabled(btnNext, currentPage >= tp);
}

function renderTable() {
  if (!tabelBody) return;
  tabelBody.innerHTML = "";
  if (!latestResults || latestResults.length === 0) {
    currentPage = 1; updatePager(); return;
  }

  const tp = totalPages();
  if (currentPage > tp) currentPage = tp;
  if (currentPage < 1) currentPage = 1;

  const start = (currentPage - 1) * PAGE_SIZE;
  latestResults.slice(start, start + PAGE_SIZE).forEach(row => {
    const clusterNum = toClusterNumber(row.kode_cluster);
    const label = kodeToLabel[clusterNum] || row.cluster_label || "";

    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>${row.provinsi ?? ""}</td>
      <td>${row.nama_bandara ?? ""}</td>
      <td>${row.tahun ?? ""}</td>
      <td>${fmtInt(row.pesawat)}</td>
      <td>${fmtInt(row.penumpang)}</td>
      <td>${fmtInt(row.bagasi)}</td>
      <td>${clusterNum ?? ""}</td>
      <td>${label}</td>
    `;
    tabelBody.appendChild(tr);
  });
  updatePager();
}

if (btnPrev) btnPrev.addEventListener("click", () => { currentPage--; renderTable(); });
if (btnNext) btnNext.addEventListener("click", () => { currentPage++; renderTable(); });

// LINE CHART
function renderChart(labels, datasets) {
  if (!ctx) return;
  destroyMainChart();

  chart = new Chart(ctx, {
    type: "line",
    data: { labels, datasets },
    options: {
      responsive: true, maintainAspectRatio: false,
      spanGaps: true,
      scales: {
        y: {
          min: -0.5,
          max: 2.5,
          ticks: {
            stepSize: 1,
            callback: (value) => {
              const originalCluster = reverseMapping[value];
              return originalCluster !== undefined ? `${originalCluster} (${kodeToLabel[originalCluster]})` : value;
            }
          }
        }
      },
      plugins: { 
        legend: { display: true },
        tooltip: {
          callbacks: {
            label: (context) => {
              const visualVal = context.parsed.y;
              const originalCluster = reverseMapping[visualVal];
              return `${context.dataset.label}: ${originalCluster} (${kodeToLabel[originalCluster]})`;
            }
          }
        }
      }
    }
  });
}

// LOAD CHART
async function loadChart() {
  const prov = provinsiSelect?.value || "";
  const band = bandaraSelect?.value || "";
  const mode = modeSelect?.value || "per-bandara";

  if (!prov) return alert("Pilih provinsi terlebih dahulu.");
  setDisabled(btnTampilkan, true);

  try {
    if (mode === "per-bandara") {
      if (!band) return alert("Pilih bandara.");
      const res = await fetch(`/api/cluster-transition?provinsi=${encodeURIComponent(prov)}&nama_bandara=${encodeURIComponent(band)}`);
      const data = await safeJson(res);

      if (data.error) throw new Error(data.error);
      const cleaned = data.map(d => ({ tahun: toYearNumber(d.tahun), cluster: toClusterNumber(d.cluster) }))
                          .filter(d => d.tahun !== null && d.cluster !== null)
                          .sort((a, b) => a.tahun - b.tahun);

      if (cleaned.length === 0) throw new Error("Data tidak ditemukan.");

      renderChart(cleaned.map(d => d.tahun), [{
        label: `Cluster - ${band}`,
        data: cleaned.map(d => visualMapping[d.cluster]),
        borderColor: CLUSTER_COLORS[0],
        fill: false, tension: 0.2
      }]);
      buildExplainLineChart_PerBandara(prov, band, cleaned);
    } else {
      const resBand = await fetch(`/api/bandara?provinsi=${encodeURIComponent(prov)}`);
      const listBand = await safeJson(resBand);
      if (!Array.isArray(listBand)) return;

      const seriesMap = new Map(); const yearSet = new Set();
      for (const nama of listBand) {
        const res = await fetch(`/api/cluster-transition?provinsi=${encodeURIComponent(prov)}&nama_bandara=${encodeURIComponent(nama)}`);
        const data = await safeJson(res);
        if (!Array.isArray(data)) continue;
        const cleaned = data.map(d => ({ tahun: toYearNumber(d.tahun), cluster: toClusterNumber(d.cluster) }))
                            .filter(d => d.tahun !== null && d.cluster !== null);
        if (cleaned.length > 0) {
          seriesMap.set(nama, cleaned);
          cleaned.forEach(d => yearSet.add(d.tahun));
        }
      }
      const labels = Array.from(yearSet).sort((a, b) => a - b);
      const datasets = Array.from(seriesMap.entries()).map(([nama, arr], i) => {
        const byYear = new Map(arr.map(d => [d.tahun, visualMapping[d.cluster]]));
        return {
          label: nama, data: labels.map(y => byYear.get(y) ?? null),
          borderColor: `hsl(${(i * 50) % 360}, 70%, 50%)`, fill: false, tension: 0.2
        };
      });
      renderChart(labels, datasets);
      buildExplainLineChart_AllBandara(prov, datasets, labels);
    }
  } catch (err) { alert(err.message); }
  finally { setDisabled(btnTampilkan, false); }
}

if (btnTampilkan) btnTampilkan.addEventListener("click", loadChart);

async function downloadByUrl(url, fallbackName) {
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error("Gagal download.");
    const blob = await res.blob();
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = fallbackName;
    link.click();
  } catch (e) { alert(e.message); }
}

// UPLOAD & PREDICT
if (formTambah) {
  formTambah.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!fileInput.files.length) return alert("Pilih file.");
    clearSection1Outputs();
    setDisabled(btnReset, true);

    const formData = new FormData();
    formData.append("file", fileInput.files[0]);

    try {
      const res = await fetch("/api/predict_file", { method: "POST", body: formData });
      const data = await safeJson(res);
      if (data.error) throw new Error(data.error);

      latestResults = data.results || [];
      renderTable(); renderPca(latestResults); renderClusterBar(latestResults);
      buildExplainAfterPredict(latestResults);

      await fetch("/api/commit_file", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ results: latestResults })
      });
      await afterCacheChanged();
      fileInput.value = "";
      setDisabled(btnDlCluster, false); setDisabled(btnDlTransition, false);
    } catch (err) { alert(err.message); }
    finally { setDisabled(btnReset, false); }
  });
}

if (btnReset) {
  btnReset.addEventListener("click", async () => {
    if (!confirm("Reset semua data?")) return;
    clearSection1Outputs(); destroyMainChart();
    await fetch("/api/reset_file", { method: "POST" });
    await afterCacheChanged();
  });
}

if (btnDlCluster) btnDlCluster.addEventListener("click", () => downloadByUrl("/download/cluster_results.csv", "hasil_cluster.csv"));
if (btnDlTransition) btnDlTransition.addEventListener("click", () => downloadByUrl("/download/cluster_transitions.csv", "pola_cluster.csv"));