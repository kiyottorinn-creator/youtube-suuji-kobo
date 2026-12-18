// 工房 kobo/engine/ のコードをそのまま読み込んでいます（手で書き直していません）
var __m={};
// ブラウザには fs も path も無いので、形だけ用意する（ファイルは読まない）
__m['fs'] = { readFileSync: function () { throw new Error('ブラウザではファイルを読みません'); } };
__m['path'] = { join: function () { return ''; } };
function require(p){var k=p.replace('./','');if(!(k in __m))throw new Error('not found: '+p);return __m[k];}

// ---- kobo/engine/yomu.js ----
__m["yomu.js"] = (function(){var module={exports:{}};var exports=module.exports;
'use strict';
// 元の3ファイル（data.csv / shutten.txt / settei.txt）を読んで、
// 「この先で使ってよい形」に揃える。ここで落ちたものは、以降いっさい原稿に出ない。
const fs = require('fs');
const path = require('path');

// 出典メモで、これが欠けていたら原稿を作らない項目
const SHUTTEN_HISSU = ['データの名前', '出したところ', '表の名前', 'URL', '取った日', '単位', '期間'];
// 設定で、これが欠けていたら既定値を使う項目
const SETTEI_KITEI = {
  'チャンネル名': '（チャンネル名）',
  '動画の題名': '（題名）',
  '語りの声': 'Kyoko',
  '1文の最大文字数': '48',
  '章の数': '6',
  '尺の目標（秒）': '600',
  '図の横幅': '1920',
  '図の縦幅': '1080',
  '章の区切り': '山と谷',
  '丸め方': 'そのまま',
};

function komeNuki(s) {
  return s.split(/\r?\n/).filter(l => l.trim() !== '' && !l.trim().startsWith('#'));
}

function koumokuYomu(text) {
  const out = {};
  const junban = [];
  for (const line of komeNuki(text)) {
    const i = line.indexOf(':');
    if (i < 0) continue;
    const k = line.slice(0, i).trim();
    const v = line.slice(i + 1).trim();
    if (!k) continue;
    out[k] = v;
    junban.push(k);
  }
  return { out, junban };
}

function suuji(s) {
  if (s == null) return null;
  const t = String(s).trim().replace(/,/g, '');
  if (t === '') return null;
  if (!/^-?\d+(\.\d+)?$/.test(t)) return null;
  return Number(t);
}

// CSVを読む。1列目を「目じるし（年など）」、2列目以降を数の列として扱う。
function csvYomuMoji(raw0) {
  const raw = String(raw0).replace(/^\uFEFF/, "");
  const lines = raw.split(/\r?\n/).filter(l => l.trim() !== '');
  if (lines.length < 2) throw new Error('data.csv の行が足りません（見出し＋1行以上が要ります）');
  const atama = lines[0].split(',').map(s => s.trim());
  if (atama.length < 2) throw new Error('data.csv の列が足りません（目じるしの列＋数の列が要ります）');
  const rows = [];
  const kesson = [];   // 欠測（数として読めなかった升）
  for (let i = 1; i < lines.length; i++) {
    const cells = lines[i].split(',').map(s => s.trim());
    const mejirushi = cells[0];
    const chi = {};
    for (let c = 1; c < atama.length; c++) {
      const v = suuji(cells[c]);
      chi[atama[c]] = v;
      if (v == null) kesson.push({ gyou: i + 1, mejirushi, retsu: atama[c], moto: cells[c] === undefined ? '（升そのものが無い）' : (cells[c] === '' ? '（空）' : cells[c]) });
    }
    rows.push({ mejirushi, chi });
  }
  return { atama, mejirushiMei: atama[0], retsu: atama.slice(1), rows, kesson };
}

// 文字列3枚から読む（ブラウザでもコマンドでも、通る関数はこれ1つ）
function yomuMoji(csvRaw, shuttenRaw, setteiRaw) {
  const shutten = koumokuYomu(shuttenRaw);
  const settei = koumokuYomu(setteiRaw);

  const tarinai = SHUTTEN_HISSU.filter(k => !shutten.out[k] || shutten.out[k] === '');
  const setteiHoju = [];
  for (const [k, v] of Object.entries(SETTEI_KITEI)) {
    if (!settei.out[k]) { settei.out[k] = v; setteiHoju.push(k); }
  }

  const csv = csvYomuMoji(csvRaw);
  return {
    shutten: shutten.out,
    shuttenJunban: shutten.junban,
    shuttenTarinai: tarinai,
    settei: settei.out,
    setteiHoju,
    csv,
  };
}

function yomu(motoDir) {
  return yomuMoji(
    fs.readFileSync(path.join(motoDir, 'data.csv'), 'utf8'),
    fs.readFileSync(path.join(motoDir, 'shutten.txt'), 'utf8'),
    fs.readFileSync(path.join(motoDir, 'settei.txt'), 'utf8')
  );
}

module.exports = { yomu, yomuMoji, suuji, SHUTTEN_HISSU, SETTEI_KITEI };

return module.exports;})();

// ---- kobo/engine/kensan.js ----
__m["kensan.js"] = (function(){var module={exports:{}};var exports=module.exports;
'use strict';
// 検算。原稿に出てよい数字を、ここで全部つくる。
// 規則は1つだけ。「2通りの出し方で同じ答えになった数字しか通さない」。
// 通らなかった数字は genko.js に渡らないので、原稿に書きようがない。

function marume(v, kata) {
  if (v == null) return null;
  if (kata === '万人') return Math.round(v / 10000);
  return v;
}
function tani(kata, motoTani) {
  if (kata === '万人') return '万人';
  return motoTani;
}
// 小数の足し算のズレを吸収する（0.1+0.2 問題）
function hitoshii(a, b, yurushi) {
  if (a == null || b == null) return false;
  const haba = yurushi != null ? yurushi : Math.max(Math.abs(a), Math.abs(b)) * 1e-9 + 1e-9;
  return Math.abs(a - b) <= haba;
}

function hashiraTsukuru(rows, retsuMei) {
  const t = [];
  for (const r of rows) {
    const v = r.chi[retsuMei];
    if (v == null) continue;
    t.push({ me: r.mejirushi, v });
  }
  return t;
}

// 山（まわりより高い点）と谷（まわりより低い点）を拾う
function yamaTani(t) {
  const yama = [], tani_ = [];
  for (let i = 1; i < t.length - 1; i++) {
    if (t[i].v > t[i - 1].v && t[i].v >= t[i + 1].v) yama.push(t[i]);
    if (t[i].v < t[i - 1].v && t[i].v <= t[i + 1].v) tani_.push(t[i]);
  }
  return { yama, tani: tani_ };
}

// 最大の年のあと、何年続けて下がったか
function sagariTsuzuki(t, saidaiIdx) {
  let n = 0;
  for (let i = saidaiIdx + 1; i < t.length; i++) {
    if (t[i].v < t[i - 1].v) n++; else break;
  }
  return n;
}

function kensan(yonda) {
  const { csv, settei, shutten } = yonda;
  const marumeKata = settei['丸め方'] || 'そのまま';
  const taniHyo = {};
  for (const part of String(shutten['単位'] || '').split('/')) {
    const i = part.indexOf('=');
    if (i > 0) taniHyo[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }

  const kekka = [];   // 検算の1件ずつ
  const kazu = {};    // 原稿が使ってよい数字（idで引く）
  let bangou = 0;
  const tsukeru = (namae, atai, dashikata, kenshou, kenshouAtai, retsuMei, taniStr, yurushi) => {
    bangou++;
    const id = 'K' + String(bangou).padStart(3, '0');
    const au = hitoshii(atai, kenshouAtai, yurushi);
    const rec = { id, namae, retsu: retsuMei, atai, tani: taniStr, dashikata, kenshou, kenshouAtai, au };
    kekka.push(rec);
    if (au) kazu[id] = rec;
    return rec;
  };

  const hashira = {};
  for (const retsuMei of csv.retsu) {
    const t = hashiraTsukuru(csv.rows, retsuMei);
    if (t.length < 3) continue;
    const motoTani = taniHyo[retsuMei] || '';
    const tn = tani(marumeKata === '万人' && motoTani === '人' ? '万人' : 'そのまま', motoTani);
    const mm = (v) => (marumeKata === '万人' && motoTani === '人') ? marume(v, '万人') : v;

    // 1. 行数
    let kazoe = 0; for (const r of csv.rows) if (r.chi[retsuMei] != null) kazoe++;
    tsukeru(`${retsuMei}：数のある行の数`, t.length, '升を上から数えた', '行の総数から、数として読めなかった升を引いた', kazoe, retsuMei, '行', 0);

    // 2. 最大
    let saidaiIdx = 0; for (let i = 1; i < t.length; i++) if (t[i].v > t[saidaiIdx].v) saidaiIdx = i;
    const saidai = t[saidaiIdx];
    tsukeru(`${retsuMei}：いちばん大きい年の値`, mm(saidai.v), `${saidai.me}年の升をそのまま読んだ`, '全部の値を大きい順に並べて先頭を取った', mm([...t].sort((a, b) => b.v - a.v)[0].v), retsuMei, tn, 0);
    tsukeru(`${retsuMei}：いちばん大きい年`, Number(saidai.me), '上から見て、それまでの最大を超えた年を覚えた', '下から見て、それ以降の最大を超えなかった年を取った', Number([...t].sort((a, b) => b.v - a.v)[0].me), retsuMei, '年', 0);

    // 3. 最小
    let saishoIdx = 0; for (let i = 1; i < t.length; i++) if (t[i].v < t[saishoIdx].v) saishoIdx = i;
    const saisho = t[saishoIdx];
    tsukeru(`${retsuMei}：いちばん小さい年の値`, mm(saisho.v), `${saisho.me}年の升をそのまま読んだ`, '全部の値を小さい順に並べて先頭を取った', mm([...t].sort((a, b) => a.v - b.v)[0].v), retsuMei, tn, 0);

    // 4. 期間の差（終-始 と 前年差の足し上げ）
    const sa = t[t.length - 1].v - t[0].v;
    let sumSa = 0; for (let i = 1; i < t.length; i++) sumSa += t[i].v - t[i - 1].v;
    tsukeru(`${retsuMei}：${t[0].me}年から${t[t.length - 1].me}年までの差`, mm(sa), '終わりの値から始まりの値を引いた', '1年ずつの増減を全部足した', mm(sumSa), retsuMei, tn, marumeKata === '万人' && motoTani === '人' ? 1 : undefined);

    // 5. 山の値からの差（「ここから減った」の根拠）
    const genzai = t[t.length - 1];
    const saidaiKara = genzai.v - saidai.v;
    let sumKara = 0; for (let i = saidaiIdx + 1; i < t.length; i++) sumKara += t[i].v - t[i - 1].v;
    tsukeru(`${retsuMei}：${saidai.me}年の山から${genzai.me}年までの差`, mm(saidaiKara), '今の値から、山の年の値を引いた', '山の年のあとの増減を全部足した', mm(sumKara), retsuMei, tn, marumeKata === '万人' && motoTani === '人' ? 1 : undefined);

    // 6. 山のあと何年続けて下がったか
    const tsuzuki = sagariTsuzuki(t, saidaiIdx);
    let kazoeSagari = 0;
    for (let i = saidaiIdx + 1; i < t.length; i++) { if (t[i].v - t[i - 1].v < 0) kazoeSagari++; else break; }
    tsukeru(`${retsuMei}：${saidai.me}年のあと続けて下がった年数`, tsuzuki, '前の年より小さい年を、途切れるまで数えた', '1年ずつの増減のうち、負の値が続いた長さを数えた', kazoeSagari, retsuMei, '年', 0);

    // 7. 増えた年・減った年の数（足すと全体になるかで確かめる）
    let fue = 0, he = 0, onaji = 0;
    for (let i = 1; i < t.length; i++) { const d = t[i].v - t[i - 1].v; if (d > 0) fue++; else if (d < 0) he++; else onaji++; }
    tsukeru(`${retsuMei}：増えた年の数`, fue, '前の年より大きい年を数えた', '増減のある年の総数から、減った年と動かなかった年を引いた', (t.length - 1) - he - onaji, retsuMei, '年', 0);
    tsukeru(`${retsuMei}：減った年の数`, he, '前の年より小さい年を数えた', '増減のある年の総数から、増えた年と動かなかった年を引いた', (t.length - 1) - fue - onaji, retsuMei, '年', 0);

    // 8. 山と谷の数
    const yt = yamaTani(t);
    tsukeru(`${retsuMei}：山（まわりより高い年）の数`, yt.yama.length, '前より高く、次より高いか同じ年を数えた', '増減が正から負に変わった回数を数えた', (() => { let c = 0; for (let i = 1; i < t.length - 1; i++) { const a = t[i].v - t[i - 1].v, b = t[i + 1].v - t[i].v; if (a > 0 && b <= 0) c++; } return c; })(), retsuMei, '個', 0);

    // 10. 年代ごとの平均（目じるしが4桁の数のときだけ）
    const nendai = [];
    if (/^\d{4}$/.test(t[0].me)) {
      const hako = new Map();
      for (const p of t) {
        const d = Math.floor(Number(p.me) / 10) * 10;
        if (!hako.has(d)) hako.set(d, []);
        hako.get(d).push(p.v);
      }
      for (const [d, arr] of [...hako.entries()].sort((a, b) => a[0] - b[0])) {
        const heikin = arr.reduce((a, b) => a + b, 0) / arr.length;
        // 突き合わせ: 足してから割る ／ 1つずつ足し込みながら平均を更新する
        let run = 0; for (let i = 0; i < arr.length; i++) run = run + (arr[i] - run) / (i + 1);
        const r = tsukeru(`${retsuMei}：${d}年代の平均`, mm(heikin), `${d}年代の${arr.length}個を足して${arr.length}で割った`, '1つずつ足し込みながら平均を更新した', mm(run), retsuMei, tn, marumeKata === '万人' && motoTani === '人' ? 1 : 1e-6);
        nendai.push({ d, kazu: arr.length, heikin: mm(heikin), id: r.id, au: r.au });
      }
    }

    // 11. 直近5年の平均
    if (t.length >= 5) {
      const go = t.slice(-5).map(p => p.v);
      const h5 = go.reduce((a, b) => a + b, 0) / 5;
      let run5 = 0; for (let i = 0; i < go.length; i++) run5 = run5 + (go[i] - run5) / (i + 1);
      tsukeru(`${retsuMei}：直近5年の平均`, mm(h5), '最後の5個を足して5で割った', '1つずつ足し込みながら平均を更新した', mm(run5), retsuMei, tn, marumeKata === '万人' && motoTani === '人' ? 1 : 1e-6);
    }

    // 12. 山を100としたときの今（指数）
    if (saidai.v !== 0) {
      const shisuu = genzai.v / saidai.v * 100;
      const shisuu2 = 100 + ((genzai.v - saidai.v) / saidai.v) * 100;
      tsukeru(`${retsuMei}：${saidai.me}年を100としたときの${genzai.me}年`, Math.round(shisuu * 10) / 10, '今の値を山の値で割って100を掛けた', '山からの差を山の値で割って100を足した', Math.round(shisuu2 * 10) / 10, retsuMei, '', 1e-6);
    }

    // 13. 山の前と後で、1年あたりどれだけ動いたか
    if (saidaiIdx > 0) {
      const maeHeikin = (saidai.v - t[0].v) / saidaiIdx;
      let maeSum = 0; for (let i = 1; i <= saidaiIdx; i++) maeSum += t[i].v - t[i - 1].v;
      tsukeru(`${retsuMei}：${t[0].me}年から${saidai.me}年まで、1年あたりの動き`, mm(maeHeikin), '山までの差を年数で割った', '1年ずつの増減を足して年数で割った', mm(maeSum / saidaiIdx), retsuMei, tn, marumeKata === '万人' && motoTani === '人' ? 1 : 1e-6);
    }
    if (saidaiIdx < t.length - 1) {
      const n = t.length - 1 - saidaiIdx;
      const atoHeikin = (genzai.v - saidai.v) / n;
      let atoSum = 0; for (let i = saidaiIdx + 1; i < t.length; i++) atoSum += t[i].v - t[i - 1].v;
      tsukeru(`${retsuMei}：${saidai.me}年から${genzai.me}年まで、1年あたりの動き`, mm(atoHeikin), '山からの差を年数で割った', '1年ずつの増減を足して年数で割った', mm(atoSum / n), retsuMei, tn, marumeKata === '万人' && motoTani === '人' ? 1 : 1e-6);
    }

    hashira[retsuMei] = { t, saidai, saidaiIdx, saisho, genzai, tsuzuki, fue, he, yama: yt.yama, tani: yt.tani, motoTani, tn, mm, nendai };
  }

  // 9. 2つの列の関係（人口が減りはじめた年に、割合はいくつだったか）
  if (csv.retsu.length >= 2) {
    const a = csv.retsu[0], b = csv.retsu[1];
    if (hashira[a] && hashira[b]) {
      const toshi = hashira[a].saidai.me;
      const gyou = csv.rows.find(r => r.mejirushi === toshi);
      const atai = gyou ? gyou.chi[b] : null;
      const hikaku = hashira[b].t.find(x => x.me === toshi);
      tsukeru(`${a}が山だった${toshi}年の、${b}`, atai, `${toshi}年の行から${b}の升を読んだ`, `${b}の並びから${toshi}年を探した`, hikaku ? hikaku.v : null, b, hashira[b].tn, 1e-9);
    }
  }

  const tsuuka = kekka.filter(k => k.au).length;
  return { kekka, kazu, hashira, tsuuka, zenbu: kekka.length, kesson: csv.kesson, marumeKata, taniHyo };
}

module.exports = { kensan };

return module.exports;})();

// ---- kobo/engine/genko.js ----
__m["genko.js"] = (function(){var module={exports:{}};var exports=module.exports;
'use strict';
// 語り原稿を組む。
// 数字は kensan が通した kazu の値しか書かない。文のたびに、使った検算の番号を残す。
// 機械が決められないところは文にせず、「人が見る箇所」に回す。

function kugiri(bun, saidai) {
  // 1文が長すぎるときは「。」で割り、それでも長ければ「、」で割る。
  // どちらでも割れないときは、そのまま返して「長すぎる文」として台帳に出す。
  if (bun.length <= saidai) return [bun];
  const maru = bun.split('。').filter(x => x !== '').map((x, i, a) => x + '。');
  if (maru.length > 1) {
    const out = [];
    for (const m of maru) out.push(...kugiri(m, saidai));
    return out;
  }
  const parts = bun.split('、');
  const out = [];
  let tame = '';
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i] + (i < parts.length - 1 ? '、' : '');
    if ((tame + p).length > saidai && tame !== '') { out.push(tame); tame = p; }
    else tame += p;
  }
  if (tame) out.push(tame);
  return out;
}

function kanma(n) {
  if (n == null) return '';
  const s = String(n);
  const [a, b] = s.split('.');
  return a.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (b ? '.' + b : '');
}

// 単位で書き方を変える。年は区切らない。割合は小数1桁にする。
// 丸めたものは全部 marumeKiroku に残して台帳に出す（耳にも画面にも、丸めた値しか出さない）。
function kaku(rec, marumeKiroku) {
  if (!rec) return null;
  const t = rec.tani || '';
  const v = rec.atai;
  if (v == null) return null;
  if (t === '年' || t === '行' || t === '個') return String(v);
  if (t === 'パーセント') {
    const m = Math.round(v * 10) / 10;
    if (m !== v) marumeKiroku.push({ id: rec.id, namae: rec.namae, moto: v, marume: m, kata: '小数1桁' });
    return String(m);
  }
  return kanma(v);
}

function genko(yonda, ken) {
  const { settei, shutten, csv } = yonda;
  const saidaiMoji = Number(settei['1文の最大文字数']) || 48;
  const shoNum = Number(settei['章の数']) || 6;
  const retsuA = csv.retsu[0];
  const retsuB = csv.retsu[1];
  const hA = ken.hashira[retsuA];
  const hB = retsuB ? ken.hashira[retsuB] : null;
  const K = (id) => ken.kazu[id];
  const marumeKiroku = [];
  const atai = (id) => kaku(K(id), marumeKiroku);
  const taniOf = (id) => { const r = K(id); return r ? r.tani : ''; };

  const sho = [];       // 章
  const hitoGaMiru = [];  // 人が見る箇所
  const tsukawanakatta = []; // 書けたのに書かなかった数字と、その理由

  const bunTsukuru = (honbun, tsukatta, meido) => ({ honbun, tsukatta, meido: meido || '語り' });

  // --- 第1章：出典を先に言う ---
  {
    const b = [];
    b.push(bunTsukuru(`この動画で使う数字は、${shutten['出したところ']}のものです。`, [], '出典'));
    b.push(bunTsukuru(`表の名前は${shutten['表の名前']}。${shutten['取った日']}に取りました。`, [], '出典'));
    b.push(bunTsukuru(`期間は${shutten['期間']}、単位は${shutten['単位']}です。`, [], '出典'));
    if (shutten['注記']) b.push(bunTsukuru(shutten['注記'], [], '出典'));
    if (shutten['読み方の注意']) b.push(bunTsukuru(shutten['読み方の注意'], [], '出典'));
    sho.push({ no: 1, midashi: 'この数字はどこから来たか', bun: b });
  }

  // --- 第2章：いちばん大きい年 ---
  if (hA) {
    const b = [];
    b.push(bunTsukuru(`${retsuA}がいちばん大きかったのは、${atai('K003')}年です。`, ['K003']));
    b.push(bunTsukuru(`そのときの${retsuA}は、${atai('K002')}${taniOf('K002')}でした。`, ['K002']));
    b.push(bunTsukuru(`いちばん小さいのは、並びの最初で${atai('K004')}${taniOf('K004')}です。`, ['K004']));
    b.push(bunTsukuru(`最初から最後までの差は、${atai('K005')}${taniOf('K005')}。`, ['K005']));
    sho.push({ no: 2, midashi: `いちばん大きい年は、${atai('K003')}年`, bun: b });
  }

  // --- 第3章：山のあと、何年続けて下がったか ---
  if (hA) {
    const b = [];
    b.push(bunTsukuru(`${atai('K003')}年のあと、${retsuA}は${atai('K007')}年続けて下がりました。`, ['K003', 'K007']));
    b.push(bunTsukuru(`山の年から今までの差は、${atai('K006')}${taniOf('K006')}です。`, ['K006']));
    b.push(bunTsukuru(`この期間で、増えた年は${atai('K008')}年、減った年は${atai('K009')}年でした。`, ['K008', 'K009']));
    sho.push({ no: 3, midashi: `山のあと、${atai('K007')}年続けて下がった`, bun: b });
  }

  // --- 第4章：機械が決められないところ（山が2つある） ---
  if (hA && hA.yama.length >= 2) {
    const yamaList = hA.yama.map(y => y.me).join('年と') + '年';
    hitoGaMiru.push({
      id: 'H001',
      doko: '第4章の言い方',
      nani: `山が${hA.yama.length}個あります（${yamaList}）。「いつから減りはじめたか」の答えが1つに決まりません。`,
      naze: `${hA.yama[0].me}年のあと一度下がり、${hA.yama[hA.yama.length - 1].me}年にもう一度上がってから下がり続けています。どちらを「減りはじめ」と呼ぶかは、言葉の決め方の問題で、数字では決まりません。`,
      dousuru: `章の見出しと語りを、自分で選んだほうに書き換えてください。工房は「いちばん大きい年＝${hA.saidai.me}年」としか言いません。`,
    });
    const b = [];
    b.push(bunTsukuru(`ただし、山は${atai('K010')}個あります。`, ['K010']));
    b.push(bunTsukuru(`減った年は全部で${atai('K009')}年で、${atai('K007')}年より多いです。`, ['K009', 'K007']));
    b.push(bunTsukuru(`つまり、山の前にも下がった年が1年あります。`, []));
    b.push(bunTsukuru(`ここから先は、言葉の決め方の話になります。`, [], '人が決める'));
    sho.push({ no: 4, midashi: '山は1つではない', bun: b, hitoGaMiru: ['H001'] });
  }

  // --- 年代ごとの平均（列ごとに1章） ---
  const nendaiSho = (h, retsuMei, no) => {
    if (!h || !h.nendai || h.nendai.length < 2) return null;
    const b = [];
    b.push(bunTsukuru(`${retsuMei}を、10年ごとの平均で見てみます。`, []));
    for (const n of h.nendai) {
      if (!ken.kazu[n.id]) continue;
      b.push(bunTsukuru(`${n.d}年代は、${atai(n.id)}${taniOf(n.id)}。${n.kazu}年ぶんの平均です。`, [n.id]));
    }
    return { no, midashi: `${retsuMei}を10年ごとに見る`, bun: b };
  };

  // --- 1年あたりの動き ---
  const ugokiSho = (h, retsuMei, no) => {
    if (!h) return null;
    const mae = ken.kekka.find(r => r.au && r.namae === `${retsuMei}：${h.t[0].me}年から${h.saidai.me}年まで、1年あたりの動き`);
    const ato = ken.kekka.find(r => r.au && r.namae === `${retsuMei}：${h.saidai.me}年から${h.genzai.me}年まで、1年あたりの動き`);
    const go = ken.kekka.find(r => r.au && r.namae === `${retsuMei}：直近5年の平均`);
    const shi = ken.kekka.find(r => r.au && r.namae === `${retsuMei}：${h.saidai.me}年を100としたときの${h.genzai.me}年`);
    const b = [];
    if (mae) b.push(bunTsukuru(`${h.t[0].me}年から${h.saidai.me}年までは、1年あたり${atai(mae.id)}${taniOf(mae.id)}の動きでした。`, [mae.id]));
    if (ato) b.push(bunTsukuru(`${h.saidai.me}年から${h.genzai.me}年までは、1年あたり${atai(ato.id)}${taniOf(ato.id)}です。`, [ato.id]));
    if (go) b.push(bunTsukuru(`直近5年の平均は、${atai(go.id)}${taniOf(go.id)}。`, [go.id]));
    if (shi) b.push(bunTsukuru(`${h.saidai.me}年を100とすると、${h.genzai.me}年は${atai(shi.id)}です。`, [shi.id]));
    if (!b.length) return null;
    return { no, midashi: `1年あたり、どれだけ動いたか`, bun: b };
  };

  // --- 1本目の列の、10年ごとと1年あたり ---
  {
    const ns = nendaiSho(hA, retsuA, sho.length + 1);
    if (ns) sho.push(ns);
    const us = ugokiSho(hA, retsuA, sho.length + 1);
    if (us) { us.midashi = `${retsuA}は、1年あたりどれだけ動いたか`; sho.push(us); }
  }

  // --- 2本目以降の列。1本につき「概要」と「10年ごと」の2章 ---
  const hiku = (retsuMei, namaeOwari) => ken.kekka.find(r => r.au && r.retsu === retsuMei && r.namae.endsWith(namaeOwari));
  for (const retsuMei of csv.retsu.slice(1)) {
    const h = ken.hashira[retsuMei];
    if (!h) continue;
    const b = [];
    const saidaiA = hiku(retsuMei, '：いちばん大きい年の値');
    const saidaiT = hiku(retsuMei, '：いちばん大きい年');
    const saishoA = hiku(retsuMei, '：いちばん小さい年の値');
    const saA = ken.kekka.find(r => r.au && r.retsu === retsuMei && r.namae.includes('までの差') && !r.namae.includes('の山から'));
    const heA = hiku(retsuMei, '：減った年の数');
    const fuA = hiku(retsuMei, '：増えた年の数');
    b.push(bunTsukuru(`同じ表には、${retsuMei}も入っています。`, []));
    if (saishoA && saidaiA) b.push(bunTsukuru(`いちばん小さいのは${atai(saishoA.id)}${taniOf(saishoA.id)}、いちばん大きいのは${atai(saidaiA.id)}${taniOf(saidaiA.id)}です。`, [saishoA.id, saidaiA.id]));
    if (saidaiT) b.push(bunTsukuru(`いちばん大きかったのは${atai(saidaiT.id)}年でした。`, [saidaiT.id]));
    if (saA) b.push(bunTsukuru(`${h.t[0].me}年から${h.t[h.t.length - 1].me}年までの差は、${atai(saA.id)}${taniOf(saA.id)}。`, [saA.id]));
    if (heA && fuA) b.push(bunTsukuru(`増えた年は${atai(fuA.id)}年、減った年は${atai(heA.id)}年です。`, [fuA.id, heA.id]));
    const midashi = (heA && Number(heA.atai) === 0) ? `${retsuMei}は、一度も下がっていない` : `${retsuMei}の動き`;
    sho.push({ no: sho.length + 1, midashi, bun: b });
    const ns = nendaiSho(h, retsuMei, sho.length + 1);
    if (ns) sho.push(ns);
    const us = ugokiSho(h, retsuMei, sho.length + 1);
    if (us) { us.midashi = `${retsuMei}は、1年あたりどれだけ動いたか`; sho.push(us); }
  }

  // --- 第6章：数えかたの但し書き ---
  {
    const b = [];
    b.push(bunTsukuru(`この動画の数字は、${ken.tsuuka}件すべて、2通りの出し方で突き合わせています。`, []));
    b.push(bunTsukuru(`合わなかったものは、1件も読み上げていません。`, []));
    if (ken.kesson.length > 0) b.push(bunTsukuru(`数として読めなかった升が${ken.kesson.length}個あり、その年は飛ばしています。`, []));
    else b.push(bunTsukuru(`数として読めなかった升は、ありませんでした。`, []));
    b.push(bunTsukuru(`出典は概要欄に、取った日といっしょに置いてあります。`, [], '出典'));
    sho.push({ no: 6, midashi: 'この数字の確かめかた', bun: b });
  }

  // 章番号を並び順に振り直す
  sho.forEach((s, i) => { s.no = i + 1; });

  // 書けたのに書かなかった数字
  const tsukattaId = new Set();
  for (const s of sho) for (const b of s.bun) for (const id of b.tsukatta) tsukattaId.add(id);
  for (const r of ken.kekka) {
    if (!r.au) { tsukawanakatta.push({ id: r.id, namae: r.namae, riyuu: '2通りの出し方で答えが合わなかった' }); continue; }
    if (!tsukattaId.has(r.id)) tsukawanakatta.push({ id: r.id, namae: r.namae, riyuu: '検算は通ったが、この尺に入れると話が散るので入れなかった' });
  }

  // 1文が長すぎるものを割る
  const bunAll = [];
  for (const s of sho) {
    const atarashii = [];
    for (const b of s.bun) {
      const parts = kugiri(b.honbun, saidaiMoji);
      for (const p of parts) {
        const rec = { sho: s.no, honbun: p, tsukatta: b.tsukatta, meido: b.meido, mojisuu: p.length, nagasugi: p.length > saidaiMoji };
        atarashii.push(rec); bunAll.push(rec);
      }
    }
    s.bun = atarashii;
  }

  // 尺に届かない章を減らすのではなく、章の数の指定と実際のずれを台帳に出す
  const shoZure = sho.length - shoNum;

  return { sho, bun: bunAll, hitoGaMiru, tsukawanakatta, shoZure, shoShitei: shoNum, saidaiMoji, marumeKiroku };
}

module.exports = { genko, kanma };

return module.exports;})();

// ---- kobo/engine/yomi.js ----
__m["yomi.js"] = (function(){var module={exports:{}};var exports=module.exports;
'use strict';
// 読み上げ用の言い換え。
// 画面に出す文はそのまま、耳に入る文だけを置き換える。置き換えたものは全部台帳に残す。

// 記号と英字の言い換え表。足すときはここに1行足す。
const IIKAE = [
  { moto: 'World Bank World Development Indicators', saki: 'ワールドバンク世界開発指標', wake: '英語の正式名称' },
  { moto: 'SP.POP.TOTL', saki: 'エスピー・ポップ・トータル', wake: '表の記号' },
  { moto: 'SP.POP.65UP.TO.ZS', saki: 'エスピー・ポップ・65アップ', wake: '表の記号' },
  { moto: '%', saki: 'パーセント', wake: '記号' },
  { moto: '-', saki: 'マイナス', wake: '記号' },
  { moto: '／', saki: 'と', wake: '記号' },
  { moto: '/', saki: 'と', wake: '記号' },
  { moto: '=', saki: 'は', wake: '記号' },
  { moto: '～', saki: 'から', wake: '記号' },
  { moto: '~', saki: 'から', wake: '記号' },
  { moto: '（', saki: '、', wake: 'かっこは間にする' },
  { moto: '）', saki: '、', wake: 'かっこは間にする' },
  { moto: '(', saki: '、', wake: 'かっこは間にする' },
  { moto: ')', saki: '、', wake: 'かっこは間にする' },
];

// 日付 2026-12-18 → 2026年12月18日
function hidukeNaosu(s, kiroku) {
  return s.replace(/(\d{4})-(\d{2})-(\d{2})/g, (m, y, mo, d) => {
    const r = `${Number(y)}年${Number(mo)}月${Number(d)}日`;
    kiroku.push({ moto: m, saki: r, wake: '日付の書き方' });
    return r;
  });
}

function yomiNaosu(bun) {
  const kiroku = [];
  let s = bun;
  s = hidukeNaosu(s, kiroku);
  for (const r of IIKAE) {
    if (s.includes(r.moto)) {
      const kaisuu = s.split(r.moto).length - 1;
      s = s.split(r.moto).join(r.saki);
      kiroku.push({ moto: r.moto, saki: r.saki, wake: r.wake, kaisuu });
    }
  }
  // 「、、」などの重なりを1つにする
  s = s.replace(/、{2,}/g, '、').replace(/、。/g, '。').replace(/^、/, '');
  return { yomi: s, kiroku };
}

module.exports = { yomiNaosu, IIKAE };

return module.exports;})();

// ---- kobo/engine/zu.js ----
__m["zu.js"] = (function(){var module={exports:{}};var exports=module.exports;
'use strict';
// 図を作る。値はCSVの数そのもので、絵は描かない。
// 目もりも点の位置も、ここで計算した数から出す（見た目を合わせるために数をいじらない）。

function nice(max, min) {
  const haba = max - min;
  if (haba <= 0) return { max: max + 1, min: min - 1, kizami: 1 };
  const keta = Math.pow(10, Math.floor(Math.log10(haba / 4)));
  const cand = [1, 2, 2.5, 5, 10].map(x => x * keta);
  let kizami = cand[cand.length - 1];
  for (const c of cand) { if (haba / c <= 6) { kizami = c; break; } }
  return { max: Math.ceil(max / kizami) * kizami, min: Math.floor(min / kizami) * kizami, kizami };
}

function orehen(t, opt) {
  const W = opt.w, H = opt.h;
  const L = 150, R = 60, T = 110, B = 90;
  const vals = t.map(x => x.v);
  const sc = nice(Math.max(...vals), Math.min(...vals));
  const x = (i) => L + (W - L - R) * (i / (t.length - 1));
  const y = (v) => T + (H - T - B) * (1 - (v - sc.min) / (sc.max - sc.min));
  const d = t.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(p.v).toFixed(1)}`).join(' ');
  const yome = (v) => opt.mm ? opt.mm(v) : v;
  const memori = [];
  for (let v = sc.min; v <= sc.max + 1e-9; v += sc.kizami) memori.push(v);
  // 年の目もり。最後は必ず出す。最後と近すぎるものは落とす（重なるため）。
  const toshiMemori = [];
  const step = Math.max(1, Math.round(t.length / 8));
  for (let i = 0; i < t.length; i += step) toshiMemori.push(i);
  const saigo = t.length - 1;
  const hababyo = (W - L - R) / (t.length - 1);
  const chikasugi = Math.ceil(70 / Math.max(1, hababyo)); // 70px より近い目もりは重なる
  while (toshiMemori.length && saigo - toshiMemori[toshiMemori.length - 1] < chikasugi && toshiMemori[toshiMemori.length - 1] !== saigo) toshiMemori.pop();
  if (toshiMemori[toshiMemori.length - 1] !== saigo) toshiMemori.push(saigo);
  let shirushi = (opt.shirushi || []).map(s => {
    const i = t.findIndex(p => p.me === s.me);
    return i < 0 ? null : { i, x: x(i), y: y(t[i].v), label: s.label, v: t[i].v, dan: 0 };
  }).filter(Boolean);
  // 印のラベルが横に近いときは、段を変えて重ならないようにする
  shirushi.sort((a, b) => a.x - b.x);
  for (let i = 1; i < shirushi.length; i++) {
    const haba = Math.max(shirushi[i].label.length, shirushi[i - 1].label.length) * 17;
    if (shirushi[i].x - shirushi[i - 1].x < haba) shirushi[i].dan = shirushi[i - 1].dan + 1;
  }
  return { W, H, L, R, T, B, sc, d, memori, toshiMemori, x, y, t, shirushi, yome };
}

function orehenSvg(g, opt) {
  const { W, H, L, R, T, B, sc, d, memori, toshiMemori, x, y, t, shirushi, yome } = g;
  const p = [];
  p.push(`<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" font-family="Hiragino Sans, Noto Sans JP, sans-serif">`);
  p.push(`<rect width="${W}" height="${H}" fill="${opt.bg || '#f7f3e8'}"/>`);
  for (const v of memori) {
    const yy = y(v).toFixed(1);
    p.push(`<line x1="${L}" y1="${yy}" x2="${W - R}" y2="${yy}" stroke="#ded7c6" stroke-width="2"/>`);
    p.push(`<text x="${L - 18}" y="${(y(v) + 9).toFixed(1)}" font-size="26" font-weight="700" fill="#6b7a72" text-anchor="end">${yome(v)}</text>`);
  }
  for (const i of toshiMemori) {
    p.push(`<text x="${x(i).toFixed(1)}" y="${H - B + 44}" font-size="26" font-weight="700" fill="#6b7a72" text-anchor="middle">${t[i].me}</text>`);
  }
  p.push(`<path d="${d}" fill="none" stroke="${opt.iro || '#13564a'}" stroke-width="6" stroke-linejoin="round"/>`);
  for (const s of shirushi) {
    p.push(`<circle cx="${s.x.toFixed(1)}" cy="${s.y.toFixed(1)}" r="14" fill="#c9552f"/>`);
    // 上に書くと題名と重なるときは、点の下に書く
    const ue = s.y - 30 - (s.dan || 0) * 42;
    const yy = (ue < T + 24) ? (s.y + 48 + (s.dan || 0) * 42) : ue;
    p.push(`<text x="${s.x.toFixed(1)}" y="${yy.toFixed(1)}" font-size="30" font-weight="900" fill="#c9552f" text-anchor="middle">${s.label}</text>`);
  }
  p.push(`<text x="${L}" y="62" font-size="46" font-weight="900" fill="#1f2a27">${opt.title}</text>`);
  if (opt.sub) p.push(`<text x="${L}" y="96" font-size="26" font-weight="700" fill="#6b7a72">${opt.sub}</text>`);
  if (opt.tani) p.push(`<text x="${L - 18}" y="${T - 28}" font-size="24" font-weight="800" fill="#6b7a72" text-anchor="end">${opt.tani}</text>`);
  if (opt.shutten) p.push(`<text x="${W - R}" y="${H - 22}" font-size="22" font-weight="700" fill="#6b7a72" text-anchor="end">${opt.shutten}</text>`);
  p.push('</svg>');
  return p.join('\n');
}

function bouSvg(rows, opt) {
  const W = opt.w, H = opt.h, L = 150, R = 60, T = 110, B = 90;
  const vals = rows.map(r => r.v);
  const sc = nice(Math.max(0, Math.max(...vals)), Math.min(0, Math.min(...vals)));
  const bw = (W - L - R) / rows.length;
  const y = (v) => T + (H - T - B) * (1 - (v - sc.min) / (sc.max - sc.min));
  const zero = y(0);
  const p = [];
  p.push(`<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" font-family="Hiragino Sans, Noto Sans JP, sans-serif">`);
  p.push(`<rect width="${W}" height="${H}" fill="${opt.bg || '#f7f3e8'}"/>`);
  for (let v = sc.min; v <= sc.max + 1e-9; v += sc.kizami) {
    p.push(`<line x1="${L}" y1="${y(v).toFixed(1)}" x2="${W - R}" y2="${y(v).toFixed(1)}" stroke="#ded7c6" stroke-width="2"/>`);
    p.push(`<text x="${L - 18}" y="${(y(v) + 9).toFixed(1)}" font-size="26" font-weight="700" fill="#6b7a72" text-anchor="end">${opt.mm ? opt.mm(v) : v}</text>`);
  }
  rows.forEach((r, i) => {
    const xx = L + bw * i + bw * 0.16;
    const w = bw * 0.68;
    const yy = Math.min(y(r.v), zero), hh = Math.abs(y(r.v) - zero);
    p.push(`<rect x="${xx.toFixed(1)}" y="${yy.toFixed(1)}" width="${w.toFixed(1)}" height="${Math.max(2, hh).toFixed(1)}" fill="${r.v < 0 ? '#c9552f' : '#13564a'}"/>`);
    // 年は必ず下の軸に書く（0の線が上にあるとき、副題と重なるため）
    p.push(`<text x="${(xx + w / 2).toFixed(1)}" y="${(H - B + 40).toFixed(1)}" font-size="22" font-weight="800" fill="#1f2a27" text-anchor="middle">${r.me}</text>`);
    p.push(`<text x="${(xx + w / 2).toFixed(1)}" y="${(yy + (r.v < 0 ? hh + 34 : -12)).toFixed(1)}" font-size="24" font-weight="900" fill="${r.v < 0 ? '#c9552f' : '#13564a'}" text-anchor="middle">${opt.mm ? opt.mm(r.v) : r.v}</text>`);
  });
  p.push(`<line x1="${L}" y1="${zero.toFixed(1)}" x2="${W - R}" y2="${zero.toFixed(1)}" stroke="#1f2a27" stroke-width="4"/>`);
  p.push(`<text x="${L}" y="62" font-size="46" font-weight="900" fill="#1f2a27">${opt.title}</text>`);
  if (opt.sub) p.push(`<text x="${L}" y="96" font-size="26" font-weight="700" fill="#6b7a72">${opt.sub}</text>`);
  if (opt.tani) p.push(`<text x="${L - 18}" y="${T - 28}" font-size="24" font-weight="800" fill="#6b7a72" text-anchor="end">${opt.tani}</text>`);
  if (opt.shutten) p.push(`<text x="${W - R}" y="${H - 22}" font-size="22" font-weight="700" fill="#6b7a72" text-anchor="end">${opt.shutten}</text>`);
  p.push('</svg>');
  return p.join('\n');
}

// 章の表紙（図のない章にも、画面に出すものを1枚用意する）
function hyoushiSvg(midashi, no, opt) {
  const W = opt.w, H = opt.h;
  // 見出しが長いと画面からはみ出すので、入る字数で折り返して、行数に合わせて字を小さくする。
  const yohaku = 160;                       // 左右に空ける幅
  const hairuHaba = W - yohaku * 2;
  let size = 76;
  const mojiHaba = (sz) => sz * 1.02;       // 全角1字ぶんのおおよその幅
  let gyou = [];
  for (let i = 0; i < 6; i++) {
    const ichigyou = Math.max(6, Math.floor(hairuHaba / mojiHaba(size)));
    gyou = [];
    for (let p = 0; p < midashi.length; p += ichigyou) gyou.push(midashi.slice(p, p + ichigyou));
    if (gyou.length <= 2) break;
    size -= 10;
    if (size <= 36) break;
  }
  const gyouTaka = size * 1.25;
  const ue = H / 2 + 36 - (gyou.length - 1) * gyouTaka / 2;
  const bun = gyou.map((g, i) => `<text x="${W / 2}" y="${(ue + i * gyouTaka).toFixed(1)}" font-size="${size}" font-weight="900" fill="#ffffff" text-anchor="middle">${g}</text>`);
  return [
    `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" font-family="Hiragino Sans, Noto Sans JP, sans-serif">`,
    `<rect width="${W}" height="${H}" fill="#13564a"/>`,
    `<text x="${W / 2}" y="${(ue - gyouTaka - 30).toFixed(1)}" font-size="40" font-weight="800" fill="#9fd9c7" text-anchor="middle">第${no}章</text>`,
    ...bun,
    opt.shutten ? `<text x="${W / 2}" y="${H - 60}" font-size="24" font-weight="700" fill="#9fd9c7" text-anchor="middle">${opt.shutten}</text>` : '',
    '</svg>',
  ].filter(Boolean).join('\n');
}

module.exports = { orehen, orehenSvg, bouSvg, hyoushiSvg, nice };

return module.exports;})();

window.KOBO = { yomu: __m['yomu.js'], kensan: __m['kensan.js'], genko: __m['genko.js'], yomi: __m['yomi.js'], zu: __m['zu.js'] };
