// main.js — 画像の読み込み、GUI、キー操作、再生ループ
import { Pane } from 'tweakpane';
import { Simulation, TEMPOS, TEMPO_LABELS } from './engine/sim.js';
import { cellMeans } from './engine/analyze.js';
import { PAT_RULES } from './engine/motions.js';
import { flatColors, tileHalves, blockHalves, splitKinds } from './engine/flat.js';
import { SCALE_LIST, blockCodes } from './engine/scale.js';
import { tileDigits } from './engine/digits.js';
import { loadBitmap, gridLayout, paddedCanvas, drawPadded, scaledCanvas, pixelsOf } from './image.js';
import { Camera } from './camera.js';
import { Renderer } from './render/renderer.js';
import { RegionBorders } from './render/region-borders.js';
import { encodeParams, decodeParams } from './share.js';
import { DIGIT_FONTS, GLYPH_SETS, GLYPH_SIZE, KANA_FONTS, formatGlyphText, makeGlyphs, parseGlyphText } from './render/glyphs.js';

// スマホ版：指で操作する端末（pointer: coarse。iPad も含む）。入力はカメラだけにし、操作は下のボタンの列で行う。
// ?mobile=1 / ?mobile=0 で切り替えられる（PC で確かめる用）
const QS = new URLSearchParams(location.search);
const MOBILE = QS.has('mobile') ? QS.get('mobile') !== '0' : matchMedia('(pointer: coarse)').matches;

const CONFIG = {
  seed: 12345,
  cellSize: 24,   // 1マスの幅（元写真の px）
  cellAspect: 4,  // 1マスの高さの比率（ASPECTS の番号）。高さ = 幅 × 比率。4 = 1:1
  K: 7,           // 状態数 = パレット色数
  regionLayout: 'bsp', // 初期の領域の形 'bsp'（seed で再帰2分割） | 'quadtree'（色のばらつきで正方形を4分割。分裂・合体はしない）
  quadRegions: 250,    // quadtree の領域数の目安（GUI の Detail。作り直し）
  bigFrac: 0.3,   // 大きなマス（2×2・4×4・8×8 マスを1マスとして計算する）にする領域の割合（即時反映）
  chaos: 0.1,     // ルール表に混ぜる完全ランダムの割合（即時反映）
  gps: 12,        // 世代/秒（即時反映）
  motion: 'flow', // 動き方 'flow'（流れる） | 'ca'（その場で変化）
  direction: 'all', // 進行方向 'all'（領域ごと） | 上下左右 | 斜め 'down-right' など（DIRECTIONS。即時反映）
  diagFrac: 0.1,    // All のとき、斜めに流れる領域の割合（即時反映）
  flatRatio: 0,   // 塗りつぶし：元の位置にないタイルのうち、一色で塗る割合（0 = 塗らない。即時反映）
  flatUnit: 'tile', // 塗り方 'tile'（マスごと） | 'state'（似た色ごと）
  flatColor: 'palette', // 塗りの色 'palette'（代表色） | 'mean'（平均色）
  flatSplit: 0,   // 2色塗りにする領域の割合。割り方（横・縦・斜め）は領域の写真から決める（0 = なし。即時反映）
  // ---- 変化（時間とともに映像を変える仕組み）----
  flavor: 'morph',        // ルールの味付け（FLAVORS）。変えると最初から作り直し
  holdMax: 200,           // A：変形が終わってから次の変形までの最大世代数（即時反映）
  morphMin: 150,          // A：変形にかける世代数の最短（即時反映）
  morphMax: 500,          // A：〃 最長（即時反映）
  inject: true,           // C：写真を流し込む（即時反映。流れるのときだけ効く）
  injectPeriod: 120,      // C：流し込みの周期（世代）（即時反映）
  topology: true,         // 領域の分裂・合体
  topologyInterval: 80,   // 領域ごとの変化の間隔の中心値（世代）
  leakEnabled: true,      // 隣からの漏れ
  leak: 0.6,              // 境界の開放率（OFFでも保持）
  tempo: false,           // E：領域ごとのテンポ（即時反映）
  tempoFast: 1,           // E：テンポの範囲 最速（TEMPOS の番号。即時反映）
  tempoSlow: 4,           // E：〃 最遅
  stagger: 120,           // 領域が崩れ始める世代のばらつき（0〜300。0 = 一斉に始まる。即時反映）
  // ---- 模様（基本セルオートマトンの模様を重ねる）----
  patFrac: 0.2,           // 模様のレイヤーを重ねる領域の割合（即時反映）
  patRules: [30, 90, 110, 150], // 模様に使うルール（即時反映）
  patSkew: true,          // 斜めに流れる領域で、模様も一緒に斜めに流す（即時反映）
  patInk: 'invert',       // 模様が 1 のマスの描き方 'tile'（領域ごとの1枚のタイル） | 'invert'（そのマスの色を反転）（描画だけに効く）
  digits: false,  // マスに文字を重ねる（GUI では Glyphs。正方形のマスのときだけ。描画だけに効く）
  digitBy: 'lum', // 番号 0〜9 の決め方（DIGIT_MODES）：'lum'（明るさ順） | 'state'（K色の分類）
  glyphSet: 'digits', // 番号に割り当てる文字（GLYPH_SETS）：'digits'（0〜9） | 'kana'（kanaText）
  digitFont: 'silkscreen', // 数字のフォント（DIGIT_FONTS）
  kanaFont: 'dotgothic',   // ひらがなのフォント（KANA_FONTS）
  kanaText: formatGlyphText([...GLYPH_SETS.kana.chars]), // ひらがなのとき番号 0〜9 に割り当てる文字（区切り。空の枠の番号は描かない。漢字・カタカナも通す）
  digitColor: '#ffffff', // 数字の色（全マス共通）
  digitShow: [0], // 表示する数字（全部に出すとうるさいので、一部だけ。ひらがなのときは使わない）
  // ---- 縮小（ノイズでマスを縮め、残りをタイルの平均色で塗る。描画だけに効く。試作）----
  shrink: 0,           // 縮める強さ（0 = OFF。1 ならノイズの値がそのまま倍率）
  shrinkScale: 4,      // ノイズの細かさ（写真の短辺あたりのノイズの山の数）
  shrinkSpeed: 2,      // ノイズが変わる速さ（100世代あたりの時間の進み）
  shrinkBias: 0,       // ノイズの値に足す量（+ で縮むマスが減る）
  shrinkContrast: 1.5, // ノイズの値の差を広げる倍率
  shrinkSteps: 8,      // 倍率の段数（0 = なめらか）
  shrinkFill: 'mean',  // 残りの塗り方 'mean'（タイルの平均色） | 'solid'（全マス共通の shrinkColor）（試作）
  shrinkColor: '#000000', // 'solid' のときの色
  // ---- 擬似3D（一時停止中だけ、マスを高さのある箱にして影を付ける。描画だけに効く。試作）----
  depth: 0,              // 高さ（基本のマスの幅の何倍まで。0 = OFF）
  depthMode: 1,          // 高さの式（DEPTH_MODES の番号）
  depthSize: 0,          // 大きさの効き（0 = 色だけ。+ なら小さいマスほど高く、− なら大きいマスほど高く）
  depthLight: 315,       // 光の来る向き（度。0 = 上、時計回り。315 = 左上）
  depthAccent: 0.05,      // 高さの緩急（タイルごとの揺らぎ・突き抜けて高いマス・極端に低いマス。0 = なし）
  depthSoft: 0.85,       // 影の柔らかさ（0 = 固い影）
  depthShadow: 0.45,     // 影の濃さ
  depthAO: 0.65,         // 接地の暗がりの濃さ
  depthKeep: true,       // 影で暗くなった分、日が当たっているところを明るくして全体の明るさを保つ（試作）
  depthRim: 0.5,         // 光の側の縁を明るくする強さ（0 = なし。試作）
  depthLive: false,      // 再生中も立体にする（重さを見る用）
  regionBorders: false, // デバッグ：領域境界（描画だけに効く。ON なら PNG にも入る）
  borderColor: 'white', // 領域境界の色（'white' / 'black'）
  fit: 'contain', // 'contain' = 全体を収める（余白） / 'cover' = 埋める（切り取り）
  // ---- 入力（カメラ。写真テクスチャを毎フレーム差し替え、分類も世代ごとに今のフレームから作り直す）----
  camera: false,    // カメラを入力にする
  camMirror: true,  // 左右反転（自撮り向け。変えると作り直し）
  camDevice: '',    // 使うカメラ（'' = 既定）
  camFacing: 'environment', // スマホ版で使うカメラの向き 'environment'（後ろ） | 'user'（前）。前なら左右反転する
};
// 既定値（Share の URL には既定値と違う項目だけを書く。スマホ版の上書き・ランダムに決める前に写しておく）
const DEFAULTS = structuredClone(CONFIG);
if (MOBILE) {
  CONFIG.camMirror = false; // 最初は後ろのカメラ
  CONFIG.fit = 'cover';     // 縦長の画面いっぱいに映す（下のボタンの列と重なっても余白が出ない）
  CONFIG.gps = 16;          // 世代/秒（PC は 12）
  CONFIG.stagger = 60;      // 崩れ始めのばらつき（PC は 120）
}
// ルールの味付け → エンジンの設定
const FLAVORS = {
  'none':         { ruleMorph: false, regionRules: false },
  'morph':        { ruleMorph: true,  regionRules: false },
  'region':       { ruleMorph: false, regionRules: true },
  'morph+region': { ruleMorph: true,  regionRules: true },
};
// マスの高さ比率の段階（高さ = 幅 × p）。kivi と同じ
// cellSize の範囲は写真の短辺に対する割合で決める（写真が変わると範囲も変わる）
//   最小：短辺の 0.5%（短辺が約200マス。写真の大きさに関係なくマスの数が一定になり、重さも一定）
//   最大：短辺の 6.25%（短辺が16マス。これより粗いと領域に分けたときに CA らしさが出にくい）。
//   Quadtree は 2%（短辺が50マス）。マスが少ないと割る余地がなく、均一な格子に近くなる
// スマホ版は最小を短辺の 1%（マスの数が 1/4。重さを抑える。実機での値は未確認）
const CELL_MIN_FRAC = MOBILE ? 0.01 : 0.005, CELL_MAX_FRAC = { bsp: 0.0625, quadtree: 0.02 }, CELL_MIN_PX = 4;
// 大きい領域ほど still に、小さい領域ほど分裂しやすくする（エンジンの sizeBias。GUI には出さない）
const SIZE_BIAS = 1;
const cellMaxFrac = () => CELL_MAX_FRAC[CONFIG.regionLayout] ?? CELL_MAX_FRAC.bsp;
const cellRange = () => {
  if (!bitmap) return { min: 12, max: 64 };
  const s = Math.min(bitmap.width, bitmap.height);
  const min = Math.max(CELL_MIN_PX, Math.round(s * CELL_MIN_FRAC));
  return { min, max: Math.max(min + 1, Math.round(s * cellMaxFrac())) };
};
const ASPECTS = [
  { p: 1 / 5, label: '1/5' }, { p: 1 / 4, label: '1/4' }, { p: 1 / 3, label: '1/3' },
  { p: 1 / 2, label: '1/2' }, { p: 1, label: '1' }, { p: 2, label: '2' },
  { p: 3, label: '3' }, { p: 4, label: '4' }, { p: 5, label: '5' },
];
const cellDims = () => {
  const { min, max } = cellRange();
  const cw = Math.min(max, Math.max(min, Math.round(CONFIG.cellSize)));
  const a = ASPECTS[Math.round(CONFIG.cellAspect)] || ASPECTS[4];
  return { cw, ch: Math.max(2, Math.round(cw * a.p)), label: a.label };
};
// サイトを開いたときにランダムに決めるもの：seed、K、cellSize（動き方は常に「流れる」から）
// cellSize は写真の短辺の 1%〜6%（対数で一様）。スマホ版は 1%〜3%（画面が小さく、6% だと横に十数マスしか並ばず粗く見えるため）。
// 写真の大きさが分かるのは最初の写真を読み込んだときなので、割合だけ先に決めておく
const RANDOM_K = [4, 10], RANDOM_CELL_FRAC = MOBILE ? [0.01, 0.03] : [0.01, 0.06];
const rand = (lo, hi) => lo + Math.random() * (hi - lo);
CONFIG.seed = Math.floor(Math.random() * 1e6);
CONFIG.K = Math.floor(rand(RANDOM_K[0], RANDOM_K[1] + 1));
let pendingCellFrac = Math.exp(rand(Math.log(RANDOM_CELL_FRAC[0]), Math.log(RANDOM_CELL_FRAC[1])));
// Share の URL から開いたとき：パラメータをランダムの初期値より優先する（GUI を作る前に入れる）。
// 写真・カメラ・世代は引き継がない。cellSize は写真の短辺に対する割合（cell）で受け取る。
// 範囲・選択肢の確認は GUI を作ったあと（validateShared）
const SHARE_SKIP = ['cellSize', 'camera', 'camMirror', 'camDevice', 'camFacing'];
const shared = decodeParams(location.search, DEFAULTS, { skip: SHARE_SKIP });
{
  if (shared.patRules) shared.patRules = shared.patRules.filter((r) => r in PAT_RULES);
  if (shared.digitShow) shared.digitShow = [...new Set(shared.digitShow.filter((d) => d >= 0 && d <= 9))].sort((a, b) => a - b);
  for (const k of ['digitColor', 'shrinkColor']) if (k in shared && !/^#[0-9a-f]{6}$/i.test(shared[k])) delete shared[k];
  if ('kanaText' in shared) shared.kanaText = formatGlyphText(parseGlyphText(shared.kanaText));
  Object.assign(CONFIG, shared);
  const cell = Number(QS.get('cell'));
  if (cell > 0 && cell < 1) pendingCellFrac = cell; // 範囲の外なら updateCellRange が寄せる
}
const ANALYSIS_SUB = 4;     // 平均色の解析解像度（1マスを最大 N×N px で見る）
const MAX_STEPS_PER_FRAME = 8; // 追いつけない分は捨てる（ゆっくりになるだけで、世代の中身は変わらない）

const canvas = document.getElementById('view');
const renderer = new Renderer(canvas);
if (MOBILE) renderer.maxDpr = 2; // 3 倍の画面でも 2 倍で描く（画素数が 4/9）
const borders = new RegionBorders(document.getElementById('region-borders'));

let bitmap = null, imgName = '';
const camera = new Camera();
let still = null;     // カメラを ON にする前の写真 { bitmap, name }（OFF にしたら戻す）
let camFrame = null;  // カメラのフレームを毎回描くキャンバス { g, pad, out, … }（out = 写真テクスチャと同じ寸法）
let sim = null;
let playing = true;
let acc = 0;          // 次の世代までの端数（世代単位）
let status = MOBILE ? '' : 'Drop an image';
let uiVisible = true;
let depthRise = 0;    // 擬似3D の立ち上がり（0〜1。止めてから伸びる）
let finder = false;   // スマホ版：ファインダー中（加工しないカメラの映像を出している）

// ---------- 作り直し ----------
function rebuild() {
  // カメラ入力では、作り直すときのフレームを「写真」として解析する（スマホ版のファインダーは CONFIG.camera が OFF なので、今の写真のまま）
  if (CONFIG.camera && camera.on) {
    bitmap = camera.grab(CONFIG.camMirror);
    imgName = 'Camera';
    updateBackdrop(bitmap);
  }
  camFrame = null;
  if (!bitmap) return;
  const t0 = performance.now();
  const { cw, ch } = cellDims();
  const g = gridLayout(bitmap.width, bitmap.height, cw, ch);
  if (g.cols < 4 || g.rows < 4) { status = 'Cells too large (lower Cell size or Aspect)'; return; }
  const padded = paddedCanvas(bitmap, g);
  const Ax = Math.max(1, Math.min(ANALYSIS_SUB, cw)), Ay = Math.max(1, Math.min(ANALYSIS_SUB, ch));
  const analysis = { data: pixelsOf(scaledCanvas(padded, g.cols * Ax, g.rows * Ay)), stride: g.cols * Ax };
  const P = { seed: CONFIG.seed, K: CONFIG.K, motion: CONFIG.motion, regionLayout: CONFIG.regionLayout, quadRegions: CONFIG.quadRegions, sizeBias: SIZE_BIAS, ...FLAVORS[CONFIG.flavor] };
  for (const k of Simulation.LIVE) P[k] = CONFIG[k];
  const io = { cols: g.cols, rows: g.rows, Ax, Ay, analysis, cw, ch };
  sim = new Simulation(P, io);
  halves = tileHalves(io);

  // 写真テクスチャは長辺を上限まで縮小する
  const k = Math.min(1, renderer.maxPhotoSize / Math.max(g.GW, g.GH));
  const photo = k < 1 ? scaledCanvas(padded, Math.round(g.GW * k), Math.round(g.GH * k)) : padded;
  renderer.setPhoto(g, photo);
  if (CONFIG.camera && camera.on) {
    const pad = k < 1 ? document.createElement('canvas') : null, out = document.createElement('canvas');
    if (pad) { pad.width = g.GW; pad.height = g.GH; }
    out.width = photo.width; out.height = photo.height;
    // 分類の作り直し用：1マス = 最大 2×2 px に縮めて平均色を取る（作り直しの 4×4 より粗いが、読み戻しが 1/4 になる）
    const an = document.createElement('canvas'), lx = Math.min(2, Ax), ly = Math.min(2, Ay);
    an.width = g.cols * lx; an.height = g.rows * ly;
    camFrame = { g, pad, out, an, io: { cols: g.cols, rows: g.rows, Ax: lx, Ay: ly }, mean: new Float32Array(g.cols * g.rows * 3), dirty: false };
  }
  layers = { sim, flat: [], digits: [], halves: [halves], means: [] };
  updateDigits();
  showSim();
  acc = 0;
  status = `Built in ${Math.round(performance.now() - t0)} ms`;
}

// 今の世代を描画に渡す（模様のレイヤーを重ねたタイル番号）
let layoutRegions = null, layoutScale = -1;
const showSim = () => {
  renderer.setSrc(sim.displaySrc(CONFIG.patInk));
  // 分裂・合体で領域が変わったとき・領域の倍率が変わったときだけ、領域ごとの描画の情報を作り直す
  if (layoutRegions !== sim.regions || layoutScale !== sim.scaleVersion) updateLayout();
};

// 領域ごとの描画の情報：大きなマスの倍率と中の位置、塗りつぶし・数字の、使っている倍率の層
function updateLayout() {
  layoutRegions = sim.regions; layoutScale = sim.scaleVersion;
  renderer.setBlocks(blockCodes(sim));
  updateFlat();
  updateDigitLayers();
  updateMeans();
}

// 縮小したマスの残りを塗る色（倍率ごとのタイルの平均色）。使っている倍率の分だけ。カメラ入力中は新しいフレームごとに作り直す
function updateMeans() {
  if (!sim || !(CONFIG.shrink > 0 || CONFIG.depth > 0)) return;
  for (const li of scalesInUse()) {
    if (layers.means[li]) continue;
    layers.means[li] = true;
    renderer.setMeans(li, scaleSim(li).mean);
  }
}
// '#rrggbb' → [r, g, b]（0〜1）
const rgb = (s) => { const h = parseInt(s.slice(1, 7), 16); return [(h >> 16 & 255) / 255, (h >> 8 & 255) / 255, (h & 255) / 255]; };
// 縮小のパラメータを描画に渡す（毎フレーム。時間は世代番号と次の世代までの割合から決める）
function updateShrink() {
  if (!sim || !(CONFIG.shrink > 0)) { renderer.setShrink(null); return; }
  renderer.setShrink({
    amount: CONFIG.shrink, scale: CONFIG.shrinkScale, time: (sim.gen + acc) * CONFIG.shrinkSpeed / 100,
    bias: CONFIG.shrinkBias, contrast: CONFIG.shrinkContrast, steps: CONFIG.shrinkSteps, seed: sim.P.seed >>> 0,
    fill: CONFIG.shrinkFill === 'solid' ? rgb(CONFIG.shrinkColor) : null,
  });
}

// 擬似3D のパラメータを描画に渡す（毎フレーム）。一時停止中だけ（Live なら再生中も）。止めてから DEPTH_RISE 秒で高さが伸びる
const DEPTH_RISE = 0.6;
function updateDepth(dt) {
  const on = sim && CONFIG.depth > 0 && (!playing || CONFIG.depthLive);
  depthRise = on ? Math.min(1, depthRise + dt / DEPTH_RISE) : 0;
  if (!on) { renderer.setDepth(null); return; }
  const e = 1 - (1 - depthRise) ** 3;
  renderer.setDepth({
    height: CONFIG.depth * e, mode: CONFIG.depthMode, weight: CONFIG.depthSize, accent: CONFIG.depthAccent,
    light: CONFIG.depthLight, soft: CONFIG.depthSoft, shadow: CONFIG.depthShadow, ao: CONFIG.depthAO,
    keep: CONFIG.depthKeep, rim: CONFIG.depthRim,
  });
}

// 倍率ごとの解析（塗りつぶし・数字に使う）。使っている倍率の分だけ、必要になったときに作って残す
// layers.flat[li]・layers.digits[li] = 描画に渡した層のパラメータ（同じなら作り直さない）
let layers = null;
const scalesInUse = () => new Set([0, ...sim.regions.map((g) => SCALE_LIST.indexOf(g.scale))]);
function scaleSim(li) {
  if (li === 0) return sim;
  const { cls, mean } = sim.scaleData(SCALE_LIST[li]);
  return { cls, mean, palette: sim.palette, K: sim.K, P: sim.P };
}
const scaleHalves = (li) => (layers.halves[li] ??= blockHalves(sim, halves, SCALE_LIST[li]));

// 塗りつぶしの色を作り直して描画に渡す（描画だけに効くので、作り直しは不要）
let halves = null; // タイルごとの半分ずつの平均色（2色塗り用。写真・グリッドが変わったときに作り直す）
function updateFlat() {
  if (!sim) return;
  if (!(CONFIG.flatRatio > 0)) { renderer.setFlat(false); return; }
  // 大きなマスの2色塗りの色は、2色塗りを使うときだけ作る（倍率 1 は写真を読み込んだときに作ってある）
  const split = CONFIG.flatSplit > 0;
  const key = [CONFIG.flatRatio, CONFIG.flatUnit, CONFIG.flatColor, split].join();
  for (const li of scalesInUse()) {
    if (layers.flat[li] === key) continue;
    layers.flat[li] = key;
    const h = li === 0 ? halves : split ? scaleHalves(li) : null;
    renderer.setFlatColors(li, flatColors(scaleSim(li), CONFIG.flatRatio, CONFIG.flatUnit, CONFIG.flatColor, h, SCALE_LIST[li] - 1));
  }
  renderer.setFlat(true, splitKinds(sim, halves, CONFIG.flatSplit));
}

// 数字の層（倍率ごとのタイルの数字）。決め方を変えたら作り直す。カメラ入力中は新しいフレームごとに作り直す
function updateDigitLayers() {
  if (!sim) return;
  for (const li of scalesInUse()) {
    if (layers.digits[li] === CONFIG.digitBy) continue;
    layers.digits[li] = CONFIG.digitBy;
    renderer.setDigits(li, tileDigits(scaleSim(li), CONFIG.digitBy));
  }
}

// 文字：正方形のマス（Aspect = 1）のときだけ描く。文字の形は文字の種類・フォントを変えたときだけ作り直す
const isSquare = () => ASPECTS[Math.round(CONFIG.cellAspect)]?.p === 1;
let glyphFont = '', glyphSeq = 0;
function updateDigits() {
  const g = renderer.grid;
  // 描く番号：数字は Show で選んだもの、ひらがなは文字の入っている枠
  const kana = CONFIG.glyphSet === 'kana', chars = parseGlyphText(CONFIG.kanaText);
  const mask = kana ? chars.reduce((m, c, d) => (c ? m | (1 << d) : m), 0) : CONFIG.digitShow.reduce((m, d) => m | (1 << d), 0);
  const on = CONFIG.digits && !!g && g.cw === g.ch && mask !== 0;
  renderer.setDigitStyle(on, rgb(CONFIG.digitColor), mask);
  if (on) updateDigitLayers();
  const set = CONFIG.glyphSet, font = kana ? CONFIG.kanaFont : CONFIG.digitFont, key = `${set}/${font}/${kana ? chars.join(',') : ''}`;
  if (on && glyphFont !== key) {
    glyphFont = key;
    const seq = ++glyphSeq;
    makeGlyphs(set, font, kana ? chars : null).then((data) => { if (seq === glyphSeq) renderer.setGlyphs(data, GLYPH_SIZE); });
  }
}

// 背景：写真のぼかし。写真を読み込んだときに1回だけ、小さく縮めてぼかした画像を作る（毎フレームは描かない）
let backdropURL = '';
function updateBackdrop(bm) {
  const S = 256, B = 12; // 縮小後の長辺、ぼかしの半径（px）
  const k = S / Math.max(bm.width, bm.height);
  const w = Math.max(1, Math.round(bm.width * k)), h = Math.max(1, Math.round(bm.height * k));
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const cx = cv.getContext('2d');
  cx.filter = `blur(${B}px)`;
  // 端が透けて暗くならないよう、少し大きく描いてはみ出させる
  cx.drawImage(bm, -2 * B, -2 * B, w + 4 * B, h + 4 * B);
  cv.toBlob((blob) => {
    if (!blob || bitmap !== bm) return;
    if (backdropURL) URL.revokeObjectURL(backdropURL);
    backdropURL = URL.createObjectURL(blob);
    document.getElementById('bg').style.backgroundImage = `url(${backdropURL})`;
  });
}

// 読み込みの順番。読み込み中に別の写真がドロップされたら、古いほうの結果は捨てる
let loadSeq = 0;
async function loadImage(blob, name, seq = ++loadSeq, done = '') {
  try {
    status = 'Loading…';
    const bm = await loadBitmap(blob);
    if (seq !== loadSeq) return;
    bitmap = bm;
    imgName = name;
    updateBackdrop(bm);
    if (pendingCellFrac) { // 最初の写真だけ、cellSize をランダムに決める
      CONFIG.cellSize = Math.round(pendingCellFrac * Math.min(bm.width, bm.height));
      pendingCellFrac = 0;
    }
    updateCellRange();
    aspectName();
    rebuild();
    if (done) status = done;
  } catch (e) {
    console.error(e);
    if (seq === loadSeq) status = 'Could not load the image';
  }
}

async function loadURL(url, name, done) {
  const seq = ++loadSeq;
  try {
    const r = await fetch(url);
    if (!r.ok) throw new Error(r.status);
    await loadImage(await r.blob(), name, seq, done);
  } catch (e) {
    console.error(e);
    if (seq === loadSeq) status = `Could not load ${name}`;
  }
}

// サンプル画像（samples/ にあるもの）。一覧はビルド時に作られるので、画像を足すだけで候補に入る
const SAMPLES = Object.entries(import.meta.glob('/samples/*.{png,jpg,jpeg,webp}', { eager: true, query: '?url', import: 'default' }))
  .map(([path, url]) => ({ name: path.split('/').pop(), url }));
let sampleIdx = -1; // 今のサンプルの番号（I キーで次へ。ドロップした写真のあとも続きから）

// サンプル画像を読み込む。パラメータはそのまま（ドロップと同じ）。カメラ入力中ならカメラを止める
function loadSample(i) {
  if (!SAMPLES.length) return;
  sampleIdx = (i + SAMPLES.length) % SAMPLES.length;
  if (camera.on) stopCamera(false);
  const s = SAMPLES[sampleIdx];
  loadURL(s.url, s.name, `Sample ${sampleIdx + 1}/${SAMPLES.length} (I: next)`);
}

// ---------- 再生ループ ----------
// 映像の中身は世代番号だけで決まる。壁時計は「いつ step するか」にしか使わない
let lastT = performance.now();
let rate = { t: lastT, n: 0, frames: 0 }; // 実測の世代/秒（0.5秒ごとに stats.rate を更新）
let camFps = 0; // カメラから届いたフレーム/秒

// カメラの新しいフレームを写真テクスチャに送る（CA の状態は変えない。一時停止中も映像は動く）
function updateCameraFrame() {
  if (!camera.on || !camera.fresh || !camFrame || !bitmap) return;
  camera.fresh = false;
  // 途中でカメラの解像度が変わったら、そのフレームで作り直す
  if (camera.width !== bitmap.width || camera.height !== bitmap.height) { onCameraSize(); return; }
  const { g, pad, out } = camFrame;
  if (pad) {
    drawPadded(pad.getContext('2d'), camera.video, g, CONFIG.camMirror);
    const ctx = out.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(pad, 0, 0, out.width, out.height);
  } else drawPadded(out.getContext('2d'), camera.video, g, CONFIG.camMirror);
  renderer.updatePhoto(out);
  camFrame.dirty = true;
}

// 今のフレームのマスごとの平均色をエンジンに渡す（パレットは固定のまま分類だけ作り直す。I がカメラに追従する）。
// 世代を進める直前に、新しいフレームがあるときだけ（1世代に最大1回）
let liveMs = 0; // かかった時間（Status に出す）
function feedCamera() {
  if (!camFrame?.dirty) return;
  camFrame.dirty = false;
  const t0 = performance.now();
  const { out, an, io, mean } = camFrame;
  // 縮小は GPU のキャンバスで行い、小さくなった画像だけを読み戻す（CPU のキャンバスに描くと、1080p の全体が読み戻される）
  const ctx = an.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(out, 0, 0, an.width, an.height);
  cellMeans({ ...io, analysis: { data: ctx.getImageData(0, 0, an.width, an.height).data, stride: an.width } }, mean);
  sim.setColors(mean);
  // 数字もタイルの今の平均色から決め直す（描いていないときは印だけ消して、描き始めたときに作る）
  layers.digits = [];
  if (renderer.digitsOn) updateDigitLayers();
  layers.means = [];
  updateMeans();
  liveMs = liveMs * 0.9 + (performance.now() - t0) * 0.1;
}
function frame(t) {
  const dt = Math.min(0.25, (t - lastT) / 1000);
  lastT = t;
  updateCameraFrame();
  if (sim && playing) {
    acc += dt * CONFIG.gps;
    let n = 0;
    while (acc >= 1 && n < MAX_STEPS_PER_FRAME) { if (!n) feedCamera(); sim.step(); acc -= 1; n++; }
    if (acc >= 1) acc = 0;
    if (n) showSim();
    rate.n += n;
  }
  if (t - rate.t >= 500) {
    stats.rate = (rate.n * 1000) / (t - rate.t);
    camFps = ((camera.frames - rate.frames) * 1000) / (t - rate.t);
    rate.t = t; rate.n = 0; rate.frames = camera.frames;
  }

  updateShrink();
  updateDepth(dt);
  if (finder) updateFinder(); // ファインダー中は加工した映像を描かない（カメラの映像を上に重ねている）
  else renderer.draw(CONFIG.fit);
  borders.draw(CONFIG.regionBorders, renderer.grid, sim?.regions ?? [], CONFIG.fit, CONFIG.borderColor);
  updateInfo();
  syncBar();
  requestAnimationFrame(frame);
}

// 「状態」パネルに出す値（モニターが定期的に読む）
function updateInfo() {
  stats.status = status;
  stats.play = !sim ? '―' : playing ? 'Playing' : 'Paused';
  stats.gen = sim ? sim.gen : 0;
  if (sim) {
    const { cw, ch } = renderer.grid;
    stats.grid = `${sim.cols}×${sim.rows} (cell ${cw}×${ch}px)`;
    stats.regions = sim.regions.length;
    stats.seed = sim.P.seed;
    stats.image = `${imgName} ${bitmap.width}×${bitmap.height}` + (camera.on ? ` ${Math.round(camFps)}fps live ${liveMs.toFixed(1)}ms` : '');
  }
}

// ---------- GUI（Tweakpane v4） ----------
const pane = new Pane({ title: 'kuva', container: document.getElementById('ui') });
// パネルの先頭：名前と一行の説明。タイトルバー（押すと畳める）を大きくして、説明を足す
{
  const bar = pane.element.querySelector('.tp-rotv_b');
  bar.classList.add('head');
  bar.insertAdjacentHTML('beforeend', '<span class="sub">PHOTO × 1D CELLULAR AUTOMATA</span>');
}
// コードから CONFIG を書き換えたら guiSync() を呼ぶ。pane.refresh() は change イベントを出すので、その間は処理を止める
let guiSyncing = false;
function guiSync() {
  guiSyncing = true;
  pane.refresh();
  guiSyncing = false;
}
// スライダーの範囲・プルダウンの選択肢を覚えておく（Share の URL の値を確かめるため）
const RANGES = {}, CHOICES = {};
const num = (f, key, label, min, max, step) => { RANGES[key] = { min, max, step }; return f.addBinding(CONFIG, key, { label, min, max, step }); };
const list = (f, key, label, options) => { CHOICES[key] = Object.values(options); return f.addBinding(CONFIG, key, { label, options }); };
// 作り直し：スライダーは離したとき（ev.last）だけ。即時：動かしている間も反映する
const onRebuild = (b, also) => b.on('change', (ev) => { if (guiSyncing) return; also?.(); if (ev.last) rebuild(); });
const onLive = (b, key, also) => b.on('change', (ev) => { if (guiSyncing) return; if (sim) sim.set(key, ev.value); also?.(); });
const tip = (b, text) => { b.element.title = text; };


// 状態（読み取り専用のモニター。左下の別パネル）
const stats = { status: '', play: '―', gen: 0, rate: 0, grid: '―', regions: 0, seed: 0, image: '―' };
const statPane = new Pane({ title: 'Status', container: document.getElementById('stat') });
const mon = (key, label, opts = {}) => statPane.addBinding(stats, key, { label, readonly: true, ...opts });
mon('status', 'Message');
mon('play', 'State');
mon('gen', 'Gen', { format: (v) => String(Math.round(v)) });
mon('rate', 'Gen/s', { format: (v) => v.toFixed(1) });
mon('rate', '', { view: 'graph', min: 0, max: 60 });
mon('grid', 'Grid');
mon('regions', 'Regions', { format: (v) => String(Math.round(v)) });
mon('seed', 'Seed', { format: (v) => String(Math.round(v)) });
mon('image', 'Image');

// Input（カメラ入力）
const fi = pane.addFolder({ title: 'Input' });
const cCamera = fi.addBinding(CONFIG, 'camera', { label: 'Camera' });
tip(cCamera, 'Use the camera as the image (C). The frame at the moment of building sets the palette and regions; after that the picture inside the cells and the pull back toward the image follow the camera. Rebuilding (R, seed, cell size…) takes the current frame. Off returns to the previous image');
const cMirror = fi.addBinding(CONFIG, 'camMirror', { label: '　└ Mirror' });
tip(cMirror, 'Flip horizontally (for a front camera)');
let cDevice = null;
// カメラの一覧（許可を取ったあとで名前が分かる）。Tweakpane は選択肢をあとから変えられないので、同じ位置に作り直す
async function updateDevices() {
  let list = [];
  try { list = await Camera.devices(); } catch (e) { console.error(e); }
  let index;
  if (cDevice) { index = fi.children.indexOf(cDevice); cDevice.dispose(); }
  const opts = Object.fromEntries(list.map((d) => [d.label, d.id]));
  if (!list.some((d) => d.id === CONFIG.camDevice)) CONFIG.camDevice = list[0]?.id ?? '';
  cDevice = fi.addBinding(CONFIG, 'camDevice', { label: '　└ Device', options: list.length ? opts : { 'Default': '' }, index });
  tip(cDevice, 'Camera to use (webcams, capture cards, virtual cameras)');
  cDevice.hidden = MOBILE || !CONFIG.camera;
  cDevice.on('change', (ev) => { if (!guiSyncing && camera.on && ev.value !== camera.deviceId) startCamera(); });
}
const refreshInput = () => {
  cCamera.hidden = MOBILE; // スマホ版は常にカメラ
  cMirror.hidden = MOBILE || !CONFIG.camera;
  if (cDevice) cDevice.hidden = MOBILE || !CONFIG.camera;
  cFacing.hidden = !MOBILE;
};
cCamera.on('change', (ev) => { if (!guiSyncing) setCamera(ev.value); });
onRebuild(cMirror);
// スマホ版：カメラの向き（Device・Mirror の代わり。前のカメラなら左右反転する）と、写真は PC で、のヒント
const cFacing = list(fi, 'camFacing', 'Camera', { 'Back': 'environment', 'Front': 'user' });
tip(cFacing, 'Back or front camera');
cFacing.on('change', () => { if (!guiSyncing) setFacing(CONFIG.camFacing); });
{
  const hint = document.createElement('div');
  hint.className = 'mobile-hint';
  hint.textContent = 'To use your own photos, open this page on a PC (drag & drop an image there).';
  fi.element.querySelector('.tp-fldv_c').appendChild(hint);
}
refreshInput();

function setFacing(f) {
  CONFIG.camFacing = f;
  CONFIG.camMirror = f === 'user';
  guiSync();
  if (finder) openFinder();
}

// cellSize は写真の短辺に対する割合を保つ（カメラと写真で短辺が違うので）
function keepCellFrac(from, to) {
  if (!from || !to) return;
  CONFIG.cellSize = Math.round(CONFIG.cellSize * Math.min(to.width, to.height) / Math.min(from.width, from.height));
}

function setCamera(on) {
  refreshInput();
  if (on) startCamera();
  else stopCamera();
}

let camSeq = 0;
// 成功したら true、失敗したらエラーの名前、別の開始に追い越されたら false
async function startCamera() {
  const seq = ++camSeq;
  ++loadSeq; // 読み込み中の写真があれば捨てる
  status = 'Starting camera…';
  try {
    if (!camera.on && bitmap) still = { bitmap, name: imgName };
    await camera.start(CONFIG.camDevice);
    if (seq !== camSeq || !CONFIG.camera) { if (seq === camSeq) camera.stop(); return false; }
    CONFIG.camDevice = camera.deviceId;
    await updateDevices();
    guiSync();
    onCameraSize();
    status = 'Camera';
    return true;
  } catch (e) {
    console.error(e);
    if (seq !== camSeq) return false;
    camera.stop();
    CONFIG.camera = false;
    guiSync();
    refreshInput();
    status = `Camera unavailable (${e.name || e.message})`;
    return e.name || e.message || 'Error';
  }
}

// カメラの寸法が決まった・変わったとき：cellSize の範囲を合わせて作り直す（rebuild がそのフレームを写真にする）
function onCameraSize() {
  const prev = bitmap;
  const size = { width: camera.width, height: camera.height };
  bitmap = size; // cellRange が寸法を読むので先に入れる（rebuild で実際のフレームに置き換わる）
  keepCellFrac(prev, size);
  updateCellRange();
  aspectName();
  rebuild();
}

// restore = 前の写真に戻す（写真をドロップしたときは戻さずに、ドロップした写真を読み込む）
function stopCamera(restore = true) {
  ++camSeq;
  if (camera.on) camera.stop();
  camFrame = null;
  if (CONFIG.camera) { CONFIG.camera = false; guiSync(); }
  refreshInput();
  if (!restore) still = null;
  if (!still) return;
  keepCellFrac(bitmap, still.bitmap);
  bitmap = still.bitmap; imgName = still.name; still = null;
  updateBackdrop(bitmap);
  updateCellRange();
  aspectName();
  rebuild();
  status = '';
}

// Regions（初期の領域の分け方。作り直し）
const fr = pane.addFolder({ title: 'Regions' });
const refreshRegions = () => {
  const quad = CONFIG.regionLayout === 'quadtree';
  cDetail.hidden = !quad;
  // quadtree では分裂・合体しない（Evolve の項目は値を残して無効にする）
  cTopology.disabled = cTopologyInterval.disabled = quad;
};
// Cell size の範囲も Layout で変わる（範囲の外なら寄せる）
tip(onRebuild(list(fr, 'regionLayout', 'Layout', { 'BSP': 'bsp', 'Quadtree': 'quadtree' }), () => { updateCellRange(); aspectName(); refreshRegions(); }),
  'Shape of the initial regions\nBSP: rectangles split in two at random positions from the seed\nQuadtree: squares split in four where the image changes most, so flat areas stay large and detailed areas get small. The seed does not change the layout. Split / merge is off. Cell size is limited to 2% of the short side')
const cDetail = num(fr, 'quadRegions', '　└ Detail', 50, 1000, 10);
tip(onRebuild(cDetail), 'Quadtree only. Number of regions (about; 50–1000). More regions split detailed areas finer; flat areas stay large. Small cells leave more room to split');

// Grid（グリッドと状態数。すべて作り直し）
const f1 = pane.addFolder({ title: 'Grid' });
tip(onRebuild(num(f1, 'seed', 'Seed', 0, 999999, 1)), 'Random seed. Same image, parameters and seed give the same video');
let cCell = null;
// cellSize のスライダーを今の写真の範囲で作り直す（Tweakpane はあとから min・max を変えられないので、同じ位置に作り直す）。
// 範囲の外にある値は範囲内に寄せる
function updateCellRange() {
  const { min, max } = cellRange();
  CONFIG.cellSize = Math.min(max, Math.max(min, Math.round(CONFIG.cellSize)));
  let index;
  if (cCell) { index = f1.children.indexOf(cCell); cCell.dispose(); }
  cCell = f1.addBinding(CONFIG, 'cellSize', { label: 'Cell size', min, max, step: 1, index });
  onRebuild(cCell, () => aspectName()); // aspectName はこの下で定義される
  tip(cCell, `Cell width in image px (${min}–${max}: 0.5%–${+(cellMaxFrac() * 100).toFixed(2)}% of the short side). The range changes with the image and Layout`);
}
updateCellRange();
// 高さ比：番号のスライダー。表示名に今の比率と高さを出す
const cAspect = num(f1, 'cellAspect', '', 0, ASPECTS.length - 1, 1);
const aspectName = () => { const d = cellDims(); cAspect.label = `Aspect ×${d.label} (${d.cw}×${d.ch})`; };
onRebuild(cAspect, () => { aspectName(); refreshDigits(); });
tip(cAspect, 'Cell height = width × 1/5 … 5');
aspectName();
tip(onRebuild(num(f1, 'K', 'Colors', 2, 12, 1)), 'Number of states (K). Cells are clustered into K colors by k-means');
tip(onLive(num(f1, 'bigFrac', 'Big cells', 0, 1, 0.1), 'bigFrac', () => sim && showSim()), // 一時停止中も描画の情報を更新する
  'Share of regions computed with 2×2, 4×4 or 8×8 cells as one cell. Larger sizes are preferred where they fit. They step every 2, 4 or 8 generations, so everything flows at the same speed on screen. 0 = off');

// Motion（動き方と速さ）
const f2 = pane.addFolder({ title: 'Motion' });
tip(onRebuild(list(f2, 'motion', 'Motion', { 'Flow': 'flow', 'In place': 'ca' }), () => { refreshFx(); refreshDir(); }),
  'Flow: the space-time diagram flows through each region\nIn place: each row changes in place as a 1D CA (for comparison)');
const cDir = list(f2, 'direction', 'Direction', {
  'All': 'all', 'Down': 'down', 'Up': 'up', 'Right': 'right', 'Left': 'left',
  'Down-right': 'down-right', 'Down-left': 'down-left', 'Up-right': 'up-right', 'Up-left': 'up-left',
});
tip(cDir, 'All: each region flows its own way, some of them diagonally (changes now and then with Region tempo)\nOthers: every region flows that way. Diagonal flow wraps around the sides of each region');
const cDiag = num(f2, 'diagFrac', '　└ Diagonal', 0, 1, 0.1);
onLive(cDiag, 'diagFrac');
tip(cDiag, 'Share of regions that flow diagonally when Direction is All. 0 = straight only');
const refreshDir = () => { cDiag.hidden = CONFIG.direction !== 'all' || CONFIG.motion !== 'flow'; };
onLive(cDir, 'direction', refreshDir);
refreshDir();
tip(onLive(num(f2, 'chaos', 'Chaos', 0, 1, 0.01), 'chaos'), 'Share of fully random entries mixed into the rule tables');
tip(num(f2, 'gps', 'Speed', 0.5, 48, 0.5), 'Generations per second'); // 再生ループが毎フレーム読む

// Render（描画だけに効く。作り直し不要）
const f3 = pane.addFolder({ title: 'Render' });
tip(list(f3, 'fit', 'Fit', { 'Contain': 'contain', 'Cover': 'cover' }), 'Contain: fit the whole image (letterbox)\nCover: fill the screen (crop)');
const cBorders = f3.addBinding(CONFIG, 'regionBorders', { label: 'Region borders' });
tip(cBorders, 'Show region boundaries as thin lines (D key). Also included in saved PNGs');
const cBorderColor = list(f3, 'borderColor', '　└ Color', { 'White': 'white', 'Black': 'black' });
tip(cBorderColor, 'Color of the region boundary lines');
// guiSync() の refresh でも change が来るので、D キーで切り替えたときもここで表示を合わせる
const refreshBorders = () => { cBorderColor.hidden = !CONFIG.regionBorders; };
cBorders.on('change', refreshBorders);
refreshBorders();
const cFlat = num(f3, 'flatRatio', 'Flat fill', 0, 1, 0.1);
const cFlatSub = [
  list(f3, 'flatUnit', '　└ Group', { 'Per tile': 'tile', 'Per color': 'state' }),
  list(f3, 'flatColor', '　└ Color', { 'Palette': 'palette', 'Mean': 'mean' }),
  num(f3, 'flatSplit', '　└ Split', 0, 1, 0.01),
];
tip(cFlat, 'Share of carried cells (photo tiles away from their original place) painted in a flat color instead. 0 = off');
tip(cFlatSub[0], 'Per tile: decide for each photo tile\nPer color: paint all tiles of the same K color together');
tip(cFlatSub[1], 'Palette: the K color the tile belongs to\nMean: the tile\'s own average color');
tip(cFlatSub[2], 'Share of regions painted in two colors: each tile is halved and each half gets its own color. The cut (horizontal, vertical or either diagonal) is picked per region to fit the photo. 0 = off');
const cDigits = f3.addBinding(CONFIG, 'digits', { label: 'Glyphs' });
const fontList = (fonts) => Object.fromEntries(Object.entries(fonts).map(([k, f]) => [f.label, k]));
const cDigitSub = [
  list(f3, 'digitBy', '　└ By', { 'Brightness': 'lum', 'State': 'state' }),
  list(f3, 'glyphSet', '　└ Set', Object.fromEntries(Object.entries(GLYPH_SETS).map(([k, g]) => [g.label, k]))),
  // フォントは文字の種類ごとに別の項目にし、使わないほうは隠す（Tweakpane は選択肢をあとから変えられない）
  list(f3, 'digitFont', '　└ Font', fontList(DIGIT_FONTS)),
  list(f3, 'kanaFont', '　└ Font', fontList(KANA_FONTS)),
  f3.addBinding(CONFIG, 'digitColor', { label: '　└ Color' }),
];
// 表示する文字：0〜9 番の切り替えを横に並べた1行（Tweakpane にない部品なので、同じ見た目の行を作って Color の下に入れる）
const cDigitShow = document.createElement('div');
cDigitShow.className = 'tp-lblv digit-show';
cDigitShow.title = 'Glyphs to draw. Cells whose glyph is off show the photo only';
cDigitShow.innerHTML = '<div class="tp-lblv_l">　└ Show</div><div class="tp-lblv_v"></div>';
for (let d = 0; d < 10; d++) {
  const el = document.createElement('label');
  el.innerHTML = `<input type="checkbox"${CONFIG.digitShow.includes(d) ? ' checked' : ''}><span>${d}</span>`;
  el.querySelector('input').addEventListener('change', () => {
    CONFIG.digitShow = [...cDigitShow.querySelectorAll('input')].flatMap((e, i) => (e.checked ? [i] : []));
    updateDigits();
  });
  cDigitShow.lastChild.appendChild(el);
}
cDigitSub[4].element.after(cDigitShow);
// ひらがなの文字：Show の代わりに入力欄（区切りで番号 0〜9。確定したら「あ,い,…」の形に書き直す）
const cKanaText = f3.addBinding(CONFIG, 'kanaText', { label: '　└ Text' });
cDigitShow.after(cKanaText.element);
cKanaText.on('change', () => {
  const t = formatGlyphText(parseGlyphText(CONFIG.kanaText));
  if (t !== CONFIG.kanaText) { CONFIG.kanaText = t; guiSync(); }
  updateDigits();
});
tip(cKanaText, 'Comma-separated, one character per glyph 0–9 (dark = 0 with Brightness). Leave a slot empty to skip that glyph, e.g. ",,,,,,,,け," draws only 8. Without commas, characters are assigned from 0 in order');
tip(cDigits, 'Square cells (Aspect ×1) only. Draws a glyph (a digit 0–9 or one of your characters) in each cell. Tiles of the same average color get the same glyph, and it moves with the tile');
tip(cDigitSub[0], 'Brightness: 10 steps by brightness, each glyph about equally common (dark = 0 / 1st character)\nState: the K color the CA sees (ones digit when K > 10)');
tip(cDigitSub[1], 'Digits: 0–9\nHiragana: the characters in Text (one per glyph 0–9)');
tip(cDigitSub[2], 'Font of the digits');
tip(cDigitSub[3], 'Font of the hiragana');
tip(cDigitSub[4], 'Color of the glyphs (same for every cell)');
const refreshDigits = () => {
  const show = isSquare() && CONFIG.digits, kana = CONFIG.glyphSet === 'kana';
  cDigits.hidden = !isSquare();
  cDigitSub.forEach((c) => { c.hidden = !show; });
  cDigitSub[2].hidden = !show || kana;
  cDigitSub[3].hidden = !show || !kana;
  cDigitShow.hidden = !show || kana;
  cKanaText.hidden = !show || !kana;
};
[cDigits, ...cDigitSub].forEach((c) => c.on('change', () => { refreshDigits(); updateDigits(); }));
cDigitSub[0].on('change', updateDigitLayers);
refreshDigits();
const refreshFlat = () => cFlatSub.forEach((c) => { c.hidden = !(CONFIG.flatRatio > 0); });
[cFlat, ...cFlatSub].forEach((c) => c.on('change', () => { refreshFlat(); updateFlat(); }));
refreshFlat();

// Shrink（試作：ノイズでマスを縮め、残りをタイルの平均色で塗る。描画だけに効く）
const fs = pane.addFolder({ title: 'Shrink' });
const cShrink = num(fs, 'shrink', 'Amount', 0, 1, 0.01);
const cShrinkSub = [
  num(fs, 'shrinkScale', '　└ Scale', 0.5, 40, 0.5),
  num(fs, 'shrinkSpeed', '　└ Speed', 0, 20, 0.1),
  num(fs, 'shrinkBias', '　└ Bias', -1, 1, 0.01),
  num(fs, 'shrinkContrast', '　└ Contrast', 0.5, 6, 0.1),
  num(fs, 'shrinkSteps', '　└ Steps', 0, 8, 1),
  list(fs, 'shrinkFill', '　└ Fill', { 'Mean': 'mean', 'Solid': 'solid' }),
  fs.addBinding(CONFIG, 'shrinkColor', { label: '　└ Color' }),
];
tip(cShrink, 'Shrinks each cell (a big cell as one) around its center by a noise field over the image, and fills the rest with the tile\'s average color. 1 = the noise value is the scale (down to nothing). 0 = off');
tip(cShrinkSub[0], 'Noise features across the short side of the image. Larger = finer');
tip(cShrinkSub[1], 'How fast the noise changes, per 100 generations (follows the generation, so it stops when paused)');
tip(cShrinkSub[2], 'Added to the noise value. + = fewer cells shrink, − = more');
tip(cShrinkSub[3], 'Spreads the noise values apart. Higher = more cells fully kept or fully shrunk');
tip(cShrinkSub[4], 'Number of size steps. 0 = smooth');
tip(cShrinkSub[5], 'Color of the space left by shrinking\nMean: the average color of the tile drawn there\nSolid: one color for every cell (Color)');
tip(cShrinkSub[6], 'Fill color of the shrunk space (Solid)');
const refreshShrink = () => {
  cShrinkSub.forEach((c) => { c.hidden = !(CONFIG.shrink > 0); });
  cShrinkSub[6].hidden = !(CONFIG.shrink > 0) || CONFIG.shrinkFill !== 'solid';
};
cShrink.on('change', () => { refreshShrink(); updateMeans(); });
cShrinkSub[5].on('change', refreshShrink);
refreshShrink();

// Depth（試作：一時停止中だけ、マスを箱にして真上から見た影を付ける。描画だけに効く）
const fd = pane.addFolder({ title: 'Depth' });
const cDepth = num(fd, 'depth', 'Height', 0, 10, 0.05);
const cDepthSub = [
  list(fd, 'depthMode', '　└ Formula', { 'Sum': 0, 'Product': 1, 'Terrace': 2, 'Peak': 3 }),
  num(fd, 'depthSize', '　└ Size', -1, 1, 0.01),
  num(fd, 'depthAccent', '　└ Accent', 0, 0.25, 0.005),
  num(fd, 'depthLight', '　└ Light', 0, 360, 1),
  num(fd, 'depthSoft', '　└ Softness', 0, 1, 0.01),
  num(fd, 'depthShadow', '　└ Shadow', 0, 1, 0.01),
  num(fd, 'depthAO', '　└ AO', 0, 1, 0.01),
  fd.addBinding(CONFIG, 'depthKeep', { label: '　└ Keep brightness' }),
  num(fd, 'depthRim', '　└ Rim', 0, 1, 0.01),
  fd.addBinding(CONFIG, 'depthLive', { label: '　└ While playing' }),
];
tip(cDepth, 'While paused, raises each cell into a block seen from straight above and casts shadows. Brighter cells stand taller (cell size via Size). Height of a bright cell, in cell widths (towers from Accent go higher). 0 = off');
tip(cDepthSub[0], 'How brightness L and cell size S set the height\nSum: L and smallness added (Size = share of size)\nProduct: L × S^−Size\nTerrace: L in 5 steps × S^−Size\nPeak: L^2.5 × S^−Size (only bright cells stand out)');
tip(cDepthSub[1], 'How cell size affects the height. + = smaller cells (shrunk, or not big cells) stand taller, − = bigger cells stand taller. 0 = brightness only');
tip(cDepthSub[2], 'Height contrast per photo tile (moves with the tile): random spread, plus a few towers far above the rest and a few pits far below. 0 = off');
tip(cDepthSub[3], 'Direction the light comes from, in degrees (0 = top, clockwise; 315 = top left). The light is fixed at 45° high');
tip(cDepthSub[4], 'Shadow edge softness. 0 = hard');
tip(cDepthSub[5], 'Shadow darkness');
tip(cDepthSub[6], 'Darkening at the foot of taller neighbours (ambient occlusion)');
tip(cDepthSub[7], 'Brighten the sunlit faces so the picture keeps its overall brightness despite the shadows (measured automatically)');
tip(cDepthSub[8], 'Highlight on the edges facing the light. 0 = off');
tip(cDepthSub[9], 'Keep the blocks while playing too (heavier; for testing)');
const refreshDepth = () => cDepthSub.forEach((c) => { c.hidden = !(CONFIG.depth > 0); });
cDepth.on('change', () => { refreshDepth(); updateMeans(); });
refreshDepth();

// Evolve（時間とともに映像を変える仕組み）
const fx = pane.addFolder({ title: 'Evolve' });
const cFlavor = list(fx, 'flavor', 'Rule mode', {
  'Switch': 'none', 'Morph': 'morph', 'Per region': 'region', 'Morph + region': 'morph+region',
});
tip(cFlavor, 'Switch: swap rules at once\nMorph: blend into the next rule over hundreds of generations\nPer region: each region gets its own rules\nMorph + region: both');
const cMorph = [
  num(fx, 'holdMax', '　└ Hold max', 0, 2000, 10),
  num(fx, 'morphMin', '　└ Morph min', 1, 3000, 10),
  num(fx, 'morphMax', '　└ Morph max', 1, 3000, 10),
];
cMorph.forEach((c) => onLive(c, c.key));
tip(cMorph[0], 'Longest hold between morphs (generations)');
tip(cMorph[1], 'Shortest morph (generations)');
tip(cMorph[2], 'Longest morph (generations)');
const cInject = fx.addBinding(CONFIG, 'inject', { label: 'Reinject' });
tip(cInject, 'Flow only. Periodically feeds the photo in from upstream, staggered per region');
const cPeriod = num(fx, 'injectPeriod', '　└ Period', 20, 360, 10);
tip(cPeriod, 'Reinject period (generations)');
onLive(cPeriod, 'injectPeriod');
const cTempo = fx.addBinding(CONFIG, 'tempo', { label: 'Region tempo' });
tip(cTempo, 'Each region runs at its own speed, which changes every 100–500 generations. The flow direction sometimes changes too');
const cTempoRange = ['tempoFast', 'tempoSlow'].map((k) => num(fx, k, '', 0, TEMPOS.length - 1, 1));
const tempoName = () => {
  cTempoRange[0].label = `　└ Fastest ${TEMPO_LABELS[CONFIG.tempoFast]}`;
  cTempoRange[1].label = `　└ Slowest ${TEMPO_LABELS[CONFIG.tempoSlow]}`;
};
cTempoRange.forEach((c) => onLive(c, c.key, tempoName));
tempoName();
const cTopology = fx.addBinding(CONFIG, 'topology', { label: 'Split / merge' });
const cTopologyInterval = num(fx, 'topologyInterval', '　└ Interval', 12, 120, 1);
onLive(cTopologyInterval, 'topologyInterval');
tip(cTopology, 'Split or merge local regions, preserving photo tiles while changing boundaries and rules. Off freezes the current layout; R restores the initial layout');
tip(cTopologyInterval, 'Generations between changes of each region (12–120). Each region waits 0.5 to 1.5 times this value: 80 means 40–120 generations, then splits itself or merges with a neighbor. Changes also scale the remaining waits');
const cLeakEnabled = fx.addBinding(CONFIG, 'leakEnabled', { label: 'Region leak' });
const cLeak = num(fx, 'leak', '　└ Amount', 0, 1, 0.05);
onLive(cLeak, 'leak');
tip(cLeakEnabled, 'Flow only. Takes in tiles from neighboring regions. Off retains the amount; tiles already carried in remain');
tip(cLeak, 'Share of the upstream edge open to neighbors. The edge is split into 4 bands, each opened or closed for 24 generations. 0 = closed, 1 = fully open. Reinject takes priority; screen edges stay closed');
const refreshFx = () => {
  cMorph.forEach((c) => { c.hidden = !FLAVORS[CONFIG.flavor].ruleMorph; });
  cPeriod.hidden = !CONFIG.inject;
  cTopologyInterval.hidden = !CONFIG.topology;
  cLeakEnabled.hidden = CONFIG.motion !== 'flow';
  cLeak.hidden = CONFIG.motion !== 'flow' || !CONFIG.leakEnabled;
  cTempoRange.forEach((c) => { c.hidden = !CONFIG.tempo; });
};
onRebuild(cFlavor, refreshFx);
onLive(cInject, 'inject', refreshFx);
onLive(cTempo, 'tempo', refreshFx);
onLive(cTopology, 'topology', refreshFx);
onLive(cLeakEnabled, 'leakEnabled', refreshFx);
refreshFx();
refreshRegions();
const cStagger = num(fx, 'stagger', 'Stagger', 0, 300, 1);
onLive(cStagger, 'stagger');
tip(cStagger, 'Each region stays as the photo until a generation between 0 and this value, then starts to break up. 0 = all regions start together. Changing it only affects regions that have not started yet');

// Pattern（基本セルオートマトンの模様を重ねる）
const fe = pane.addFolder({ title: 'Pattern' });
const cPat = num(fe, 'patFrac', 'Amount', 0, 1, 0.1);
onLive(cPat, 'patFrac');
tip(cPat, 'Share of regions (rows of 24+ cells) overlaid with an elementary CA pattern (see Ink for how it is drawn). Pick the rules below');
// 模様に使うルール：ルールごとのチェックボックス。各領域は ON のルールの中から1つ選ぶ
const patOn = Object.fromEntries(Object.keys(PAT_RULES).map((r) => [r, CONFIG.patRules.includes(+r)]));
for (const r of Object.keys(PAT_RULES)) {
  const c = fe.addBinding(patOn, r, { label: `　└ Rule ${r}` });
  c.on('change', () => {
    CONFIG.patRules = Object.keys(patOn).filter((k) => patOn[k]).map(Number);
    if (sim) sim.set('patRules', CONFIG.patRules);
  });
}
// 模様が 1 のマスの描き方（描画だけに効く）
const cPatInk = list(fe, 'patInk', 'Ink', { 'Tile': 'tile', 'Invert': 'invert' });
cPatInk.on('change', () => { if (sim) showSim(); });
tip(cPatInk, 'How cells where the pattern is 1 are drawn\nTile: one photo tile per region\nInvert: the cell\'s own color, inverted (negative)');
// 斜めに流れる領域で、模様（三角形）も一緒に斜めに流すか
tip(onLive(fe.addBinding(CONFIG, 'patSkew', { label: 'Skew' }), 'patSkew'),
  'In diagonally flowing regions, the pattern flows diagonally too (the triangles lean). Off: the pattern flows straight');

// キー操作の一覧（パネルの一番下。ボタンは置かず、操作はキーだけ）
pane.addBlade({ view: 'separator' });
{
  const keys = document.createElement('dl');
  keys.className = 'keys';
  for (const [k, v] of [['Space', 'PLAY / PAUSE'], ['N', 'NEW SEED'], ['R', 'RESET'], ['F', 'FULLSCREEN'], ['H', 'HIDE GUI'], ['S', 'SAVE PNG'], ['I', 'NEXT SAMPLE'], ['C', 'CAMERA'], ['D', 'BORDERS']]) {
    keys.insertAdjacentHTML('beforeend', `<dt>${k}</dt><dd>${v}</dd>`);
  }
  // パネルの中身の入れ物に入れる（タイトルを押して畳んだときに一緒に隠れるように）
  pane.element.querySelector('.tp-rotv_c').appendChild(keys);
}

// Share の URL の値を確かめる：範囲の外は寄せ、選択肢にない値は既定値に戻す。直したら GUI と表示・非表示を合わせる
function validateShared() {
  let fixed = false;
  for (const k of Object.keys(shared)) {
    const v = CONFIG[k];
    if (RANGES[k]) {
      const { min, max, step } = RANGES[k];
      let w = Math.min(max, Math.max(min, v));
      if (step >= 1) w = min + Math.round((w - min) / step) * step; // 番号のスライダー（Aspect、テンポなど）は整数に
      if (w !== v) { CONFIG[k] = w; fixed = true; }
    }
    if (CHOICES[k] && !CHOICES[k].includes(CONFIG[k])) { CONFIG[k] = DEFAULTS[k]; fixed = true; }
  }
  if (!fixed) return;
  guiSync();
  aspectName(); tempoName();
  refreshRegions(); refreshDir(); refreshBorders(); refreshDigits(); refreshFlat(); refreshShrink(); refreshDepth(); refreshFx();
}
validateShared();

// Share：今のパラメータを入れた URL をクリップボードにコピーする（左下のリンク。写真・カメラ・世代は入れない）
function shareURL() {
  const extra = {};
  if (bitmap) extra.cell = +(CONFIG.cellSize / Math.min(bitmap.width, bitmap.height)).toFixed(5);
  const q = encodeParams(CONFIG, DEFAULTS, { skip: SHARE_SKIP, always: ['seed', 'K'], extra });
  return `${location.origin}${location.pathname}?${String(q).replaceAll('%2C', ',')}`; // カンマはそのままでも読める
}
{
  const a = document.getElementById('share');
  let timer = 0;
  a.addEventListener('click', async (e) => {
    e.preventDefault();
    a.blur();
    const url = shareURL();
    try {
      await navigator.clipboard.writeText(url);
      status = 'Link copied';
      a.textContent = 'Copied';
      clearTimeout(timer);
      timer = setTimeout(() => { a.textContent = 'Share'; }, 1500);
    } catch (err) {
      console.error(err);
      status = 'Could not copy the link';
      window.prompt('Copy this link', url);
    }
  });
}

// ---------- スマホ版（撮影の流れ・下のボタンの列・タブのパネル・最初の画面） ----------
// カメラアプリと同じ流れ：ファインダー（加工しないカメラの映像）→ SHOOT で今のフレームを写真にして、その写真を崩し続ける → BACK でファインダーへ。
// ライブ映像は加工しない（PC のカメラ入力とは別。CONFIG.camera は OFF のまま）。撮ったらカメラは止める
function setFinder(on) {
  finder = on;
  document.body.classList.toggle('finder', on);
  syncWakeLock();
}
// ファインダーの映像の見え方を、加工した映像と同じ切り取り方・左右反転にする
function updateFinder() {
  const v = camera.video;
  v.style.objectFit = CONFIG.fit;
  v.style.transform = CONFIG.camMirror ? 'scaleX(-1)' : '';
}

// カメラを開いてファインダーにする（最初の画面のボタン・BACK・前後の切り替え・アプリから戻ったとき）。
// 失敗したら最初の画面に戻して理由を出す
async function openFinder() {
  const body = document.body, btn = document.getElementById('start-btn'), msg = document.getElementById('start-msg');
  const seq = ++camSeq;
  btn.disabled = true;
  status = 'Starting camera…';
  let err = '';
  try {
    // 長辺 1920 を目安にする（撮った1枚を加工するだけなので、ライブの加工より大きくしてよい）
    await camera.start('', { facing: CONFIG.camFacing, size: 1920 });
  } catch (e) {
    console.error(e);
    err = e.name || e.message || 'Error';
  }
  if (seq !== camSeq) return; // 別の開始・撮影に追い越された
  btn.disabled = false;
  if (!err) {
    status = 'Camera';
    body.classList.remove('intro');
    setPlaying(false); // 後ろの加工は止めておく（見えないので）
    setFinder(true);
    return;
  }
  camera.stop();
  setFinder(false);
  setPlaying(true); // 最初の画面の後ろでは今の写真が流れる
  body.classList.add('intro');
  btn.textContent = 'Try again';
  status = `Camera unavailable (${err})`;
  msg.textContent = err === 'NotAllowedError'
    ? 'Camera access was blocked. Allow the camera for this site in your browser settings, then try again.'
    : err === 'NotFoundError' ? 'No camera was found on this device.' : `Could not start the camera (${err}).`;
}

// SHOOT：今のフレームを写真にして、カメラを止めて加工を始める（写真をドロップしたのと同じ。cellSize は短辺に対する割合を保つ）
function shoot() {
  if (!finder || !camera.live || !camera.width) return;
  const shot = camera.grab(CONFIG.camMirror);
  ++camSeq;
  camera.stop();
  keepCellFrac(bitmap, shot);
  bitmap = shot; imgName = 'Shot';
  updateBackdrop(shot);
  updateCellRange();
  aspectName();
  rebuild();
  setFinder(false);
  setPlaying(true);
}

function setupMobile() {
  const body = document.body;
  body.classList.add('mobile', 'intro');
  document.getElementById('start-btn').addEventListener('click', openFinder);
  // ファインダーの映像（カメラの video をそのまま重ねる）
  camera.video.id = 'finder';
  document.body.insertBefore(camera.video, document.getElementById('region-borders'));

  // 下のボタンの列
  const bar = document.getElementById('bar');
  const act = {
    play: togglePlay,
    shoot,
    back: openFinder,
    seed: newSeed,
    flip: () => setFacing(CONFIG.camFacing === 'user' ? 'environment' : 'user'),
    save: savePNG,
    full: toggleFullscreen,
    params: () => body.classList.toggle('sheet'),
  };
  for (const b of bar.querySelectorAll('button')) {
    b.addEventListener('click', () => {
      act[b.dataset.act]();
      b.classList.toggle('on', b.dataset.act === 'params' && body.classList.contains('sheet'));
    });
  }
  // iPhone の Safari は要素のフルスクリーンができないので、できるときだけ出す（Android・iPad）
  bar.querySelector('[data-act="full"]').hidden = !document.fullscreenEnabled;
  // 右上のマーク：UI を出し入れする（H と同じ）
  document.getElementById('ui-mark').addEventListener('click', toggleUI);

  // パラメータのパネル：フォルダをタブで1つずつ出す。Status もタブの1つにする
  const ui = document.getElementById('ui');
  const folders = pane.children.filter((c) => typeof c.title === 'string' && 'expanded' in c);
  ui.appendChild(statPane.element);
  const tabs = document.createElement('div');
  tabs.className = 'tabs';
  ui.prepend(tabs);
  const names = [...folders.map((f) => f.title), 'Status'];
  const select = (i) => {
    folders.forEach((f, j) => { f.hidden = j !== i; f.expanded = true; });
    pane.element.style.display = i < folders.length ? '' : 'none';
    statPane.element.style.display = i < folders.length ? 'none' : '';
    [...tabs.children].forEach((t, j) => t.classList.toggle('on', j === i));
    ui.scrollTop = 0;
  };
  names.forEach((n, i) => {
    const t = document.createElement('button');
    t.type = 'button';
    t.textContent = n;
    t.addEventListener('click', () => select(i));
    tabs.appendChild(t);
  });
  select(names.indexOf('Motion'));
}

// 再生ボタンの表示を今の状態に合わせる（毎フレーム呼ぶ。変わったときだけ書き換える）
const PLAY_ICON = '<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg><span>PLAY</span>';
const PAUSE_ICON = '<svg viewBox="0 0 24 24"><path d="M8 5v14M16 5v14"/></svg><span>PAUSE</span>';
let barPlaying = null;
function syncBar() {
  if (!MOBILE || barPlaying === playing) return;
  barPlaying = playing;
  document.querySelector('#bar [data-act="play"]').innerHTML = playing ? PAUSE_ICON : PLAY_ICON;
}

function newSeed() {
  CONFIG.seed = Math.floor(Math.random() * 1e6);
  guiSync();
  rebuild();
}

// PNG 書き出し：今の世代を、元写真の範囲・写真テクスチャと同じ解像度で（画面の余白・切り取りには関係しない）
// 乱数も step() も使わないので、書き出しても映像は変わらない
function savePNG() {
  if (!sim) return;
  const gen = sim.gen, seed = sim.P.seed;
  const cv = renderer.snapshot();
  if (!cv) return;
  if (CONFIG.regionBorders) borders.drawOnto(cv, renderer.grid, sim.regions, CONFIG.borderColor); // 画面で見えているときは PNG にも入れる
  cv.toBlob(async (blob) => {
    if (!blob) { status = 'PNG を書き出せませんでした'; return; }
    const name = `kuva_s${seed}_g${String(gen).padStart(6, '0')}.png`;
    // スマホ版は共有の画面から保存する（iOS ではダウンロードすると写真アプリではなく「ファイル」に入るため）。
    // 共有できない・断られたときはダウンロードにする。キャンセルしたら何もしない
    if (MOBILE) {
      const file = new File([blob], name, { type: 'image/png' });
      if (navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({ files: [file] });
          status = `Shared ${name} (${cv.width}×${cv.height})`;
          return;
        } catch (e) {
          if (e.name === 'AbortError') return;
          console.error(e);
        }
      }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    status = `書き出し ${a.download}（${cv.width}×${cv.height}）`;
  }, 'image/png');
}

function togglePlay() { setPlaying(!playing); }
const AUTO_PAUSED = 'Paused (tab hidden)';
function setPlaying(v) {
  playing = v;
  if (playing && status === AUTO_PAUSED) status = '';
  syncWakeLock();
}

// スマホ版：再生中は画面を消さない（Wake Lock。ファインダー中も。ページが隠れるとブラウザが自動で外す）
let wakeLock = null, wakeBusy = false;
async function syncWakeLock() {
  if (!MOBILE || !navigator.wakeLock || wakeBusy) return;
  const want = (playing || finder) && !document.hidden;
  wakeBusy = true;
  try {
    if (want && !wakeLock) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } else if (!want && wakeLock) {
      await wakeLock.release();
      wakeLock = null;
    }
  } catch (e) {
    console.warn('Wake Lock', e); // 電池が少ないときなどは断られる
  } finally {
    wakeBusy = false;
  }
}

// タブが見えなくなったら（タブの切り替え・最小化など）一時停止する。見えるようになっても自動では再開しない。
// ウィンドウのフォーカスが外れただけ（blur）では止めない：2画面目に映しながら別のアプリを触ることがあるため
document.addEventListener('visibilitychange', () => {
  if (document.hidden && playing) {
    setPlaying(false);
    status = AUTO_PAUSED;
  }
  // スマホ版：アプリを切り替えるとカメラが止まることがあるので、ファインダー中なら戻ったら開き直す
  if (!document.hidden && MOBILE && finder && !camera.live) openFinder();
});

function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen().catch((e) => { status = `Fullscreen failed (${e.message})`; });
}

function toggleUI() {
  uiVisible = !uiVisible;
  // パネルの入れ物（.panel）・リンクごと CSS で隠す
  document.body.classList.toggle('bare', !uiVisible);
}

// ---------- キー操作 ----------
window.addEventListener('keydown', (e) => {
  const el = document.activeElement, tag = el && el.tagName;
  // 文字を入力する欄だけは、キー操作を奪わない（チェックボックスを触ったあとでも H や Space は効くように）
  if ((tag === 'INPUT' && el.type !== 'checkbox') || tag === 'SELECT' || tag === 'TEXTAREA') return;
  if (tag === 'INPUT') el.blur();
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  // GUI のボタンにフォーカスが残っていると、Space でそのボタンも押されてしまうので外す
  if (tag === 'BUTTON') document.activeElement.blur();
  const k = e.key.toLowerCase();
  if (e.code === 'Space') { e.preventDefault(); togglePlay(); }
  else if (k === 'f') toggleFullscreen();
  else if (k === 'h') toggleUI();
  else if (k === 'n') newSeed();
  else if (k === 'r') rebuild();
  else if (k === 's') savePNG();
  else if (k === 'i') loadSample(sampleIdx + 1);
  else if (k === 'c') { CONFIG.camera = !CONFIG.camera; guiSync(); setCamera(CONFIG.camera); }
  else if (k === 'd') { CONFIG.regionBorders = !CONFIG.regionBorders; guiSync(); } // 描くのは毎フレームの再生ループ
});

// ---------- D&D ----------
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => {
  e.preventDefault();
  const f = e.dataTransfer.files[0];
  if (!f) return;
  if (!f.type.startsWith('image/')) { status = 'Drop an image file'; return; }
  if (camera.on) stopCamera(false);
  loadImage(f, f.name);
});

if (MOBILE) setupMobile();

// 最初の写真：?img=URL があればそれ（開発用）、なければサンプル画像からランダムに1枚
const q = new URLSearchParams(location.search).get('img');
if (q) loadURL(q, q.split('/').pop());
else loadSample(Math.floor(Math.random() * SAMPLES.length));

requestAnimationFrame(frame);
