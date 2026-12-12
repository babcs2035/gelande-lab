import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CHANGE_ITEMS_MAX,
  commentLines,
  diffComment,
  diffNewsItems,
  isFirstLook,
  isNewsWorthyTitle,
  isOperationPost,
  isOperationText,
  mergeChangeItems,
  plainText,
  readChangeItems,
  socialPostItem,
} from "./material";

const at = (iso: string) => new Date(iso);

test("plainText はタグを外して改行をそろえる", () => {
  assert.equal(
    plainText(
      "<p>本日オープン</p><p>全コース&nbsp;滑走可<br>お待ちしています</p>",
    ),
    "本日オープン\n全コース 滑走可\nお待ちしています",
  );
});

test("plainText は画面に出ない部分（コメントアウト・script）を文にしない", () => {
  assert.equal(
    plainText(
      '<h2><span>営業案内</span></h2><!--<p><font color="red">11月20日(金)オープン予定！</font></p>--><script>var a = "<p>x</p>";</script><p>12月12日から営業を休止します</p>',
    ),
    "営業案内\n12月12日から営業を休止します",
  );
});

test("コメントは改行と句点で行に分け、短すぎる行は捨てる", () => {
  assert.deepEqual(
    commentLines("晴れ\n12/13から営業を休止します。再開は未定です。"),
    ["12/13から営業を休止します。", "再開は未定です。"],
  );
});

test("毎日書き直されるコメントは、日付と天気が変わっても新しい行に数えない", () => {
  const first = diffComment({
    previousText: null,
    previousKeys: [],
    comment:
      "12月11日(木) 天候:晴れ 気温-3℃ 積雪80cm\n本日は全コース滑走可能です。",
    observedAt: at("2026-12-11T00:00:00Z"),
  });
  assert.equal(first.relevantLines.length, 1);
  const next = diffComment({
    previousText: "x",
    previousKeys: first.seenKeys,
    comment:
      "12月12日(金) 天候:雪 気温-5℃ 積雪95cm\n本日は全コース滑走可能です。",
    observedAt: at("2026-12-12T00:00:00Z"),
  });
  assert.equal(next.unchanged, false);
  // 天気の行は変わったが、営業に関わる行は増えていない
  assert.deepEqual(next.addedLines, ["12月12日(金) 天候:雪 気温-5℃ 積雪95cm"]);
  assert.deepEqual(next.relevantLines, []);
});

test("日付を書き直さないまま翌日になった行も、見たことのある行として扱う", () => {
  const first = diffComment({
    previousText: null,
    previousKeys: [],
    comment: "12月10日 本日は第1リフトのみ運行します。",
    observedAt: at("2026-12-10T01:00:00Z"),
  });
  const next = diffComment({
    previousText: "x",
    previousKeys: first.seenKeys,
    comment: "12月10日 本日は第1リフトのみ運行します。\n明日は強風の予報です。",
    observedAt: at("2026-12-11T01:00:00Z"),
  });
  assert.deepEqual(next.addedLines, ["明日は強風の予報です。"]);
});

test("延期先の日付だけが変わった知らせは新しい行として拾う", () => {
  const first = diffComment({
    previousText: null,
    previousKeys: [],
    comment: "オープン日を12/19(土)に延期します。",
    observedAt: at("2026-12-11T00:00:00Z"),
  });
  const next = diffComment({
    previousText: "x",
    previousKeys: first.seenKeys,
    comment: "オープン日を12/26(土)に延期します。",
    observedAt: at("2026-12-15T00:00:00Z"),
  });
  assert.deepEqual(next.relevantLines, ["オープン日を12/26(土)に延期します。"]);
});

test("文が同じなら unchanged", () => {
  const diff = diffComment({
    previousText: "営業を休止します。",
    previousKeys: [],
    comment: "<p>営業を休止します。</p>",
    observedAt: at("2026-12-11T00:00:00Z"),
  });
  assert.equal(diff.unchanged, true);
});

test("営業に関わる語を拾い、施設だけの知らせは拾わない", () => {
  for (const text of [
    "12/13(土)より営業を休止します",
    "雪不足のためオープンを延期いたします",
    "本日は強風のためゴンドラ運休",
    "今シーズンの営業は3/29で終了しました",
    "第3ゲレンデ 滑走可",
    "全面滑走可能になりました",
    "CLOSE",
    "ゲレンデの準備が整い次第ご案内いたします",
    "12/12より20分間隔で運行予定",
    "2026シーズンファイナルデー",
  ])
    assert.equal(isOperationText(text), true, text);
  for (const text of [
    "営業時間 8:30〜16:30",
    "レストランは本日休業です",
    "積雪 120cm 天気 晴れ",
    "OPEN 8:30",
    "レンタルショップの営業を再開しました",
    "今シーズンもたくさんのお客様にご利用いただきありがとうございました",
  ])
    assert.equal(isOperationText(text), false, text);
});

test("題名だけで材料になりそうだと分かるのは、営業・料金・積雪の語があるもの", () => {
  assert.equal(isNewsWorthyTitle("リフト券 早割販売のご案内"), true);
  assert.equal(isNewsWorthyTitle("12/13の営業について"), true);
  assert.equal(isNewsWorthyTitle("アルバイトスタッフ募集"), false);
});

const items = [
  {
    title: "12/13からの営業休止について",
    url: "https://a.example/n/3",
    date: "2026-12-11",
  },
  { title: "スタッフ募集", url: "https://a.example/n/2", date: "2026-12-10" },
  {
    title: "今季のオープン日",
    url: "https://a.example/n/1",
    date: "2026-11-20",
  },
];

test("お知らせは見たことのない項目だけを返す", () => {
  const first = diffNewsItems({
    previousKeys: [],
    items: items.slice(1),
    baseline: false,
    observedAt: at("2026-12-10T03:00:00Z"),
  });
  assert.equal(first.newItems.length, 2);
  const next = diffNewsItems({
    previousKeys: first.seenKeys,
    items,
    baseline: false,
    observedAt: at("2026-12-11T03:00:00Z"),
  });
  assert.deepEqual(
    next.newItems.map(item => item.url),
    ["https://a.example/n/3"],
  );
});

test("題名に営業の語が無い新しい項目も、変化にする", () => {
  const vague = [
    { title: "おトク。", url: "https://a.example/n/9", date: "2026-12-11" },
    { title: "今週末について", url: "https://a.example/n/8", date: null },
    {
      title: "『土日も全休』",
      url: "https://a.example/n/7",
      date: "2026-12-11",
    },
  ];
  const diff = diffNewsItems({
    previousKeys: [],
    items: vague,
    baseline: false,
    observedAt: at("2026-12-11T03:00:00Z"),
  });
  assert.deepEqual(
    diff.newItems.map(item => item.title),
    ["おトク。", "今週末について", "『土日も全休』"],
  );
  const again = diffNewsItems({
    previousKeys: diff.seenKeys,
    items: vague,
    baseline: false,
    observedAt: at("2026-12-11T06:00:00Z"),
  });
  assert.equal(again.newItems.length, 0);
});

test("待っている項目が上限を超えたら、題名に語の無い古い項目から外す", () => {
  const item = (title: string, n: number) => ({
    title,
    url: `https://a.example/m/${n}`,
    date: null,
  });
  const current = [
    item("12/19オープンのお知らせ", 0),
    ...Array.from({ length: CHANGE_ITEMS_MAX - 1 }, (_, n) =>
      item(`今日のひとこと ${n}`, n + 1),
    ),
  ];
  const merged = mergeChangeItems(current, [
    item("今日のひとこと 新", 100),
    item("強風のためゴンドラ運休", 101),
  ]);
  assert.equal(merged.length, CHANGE_ITEMS_MAX);
  const titles = merged.map(entry => entry.title);
  assert.equal(titles[0], "12/19オープンのお知らせ");
  assert.equal(titles.includes("今日のひとこと 0"), false);
  assert.equal(titles.includes("今日のひとこと 1"), false);
  assert.equal(titles.at(-1), "強風のためゴンドラ運休");
});

test("お知らせを初めて読めたときは、ここ数日の項目だけを新しい項目にする", () => {
  const diff = diffNewsItems({
    previousKeys: [],
    items,
    baseline: true,
    observedAt: at("2026-12-11T03:00:00Z"),
  });
  assert.deepEqual(
    diff.newItems.map(item => item.url),
    ["https://a.example/n/3", "https://a.example/n/2"],
  );
  assert.equal(diff.seenKeys.length, 3);
});

test("同じURLでも題名が変わったら新しい項目", () => {
  const first = diffNewsItems({
    previousKeys: [],
    items: [
      { title: "営業のお知らせ", url: "https://a.example/info", date: null },
    ],
    baseline: false,
    observedAt: at("2026-12-11T03:00:00Z"),
  });
  const next = diffNewsItems({
    previousKeys: first.seenKeys,
    items: [
      {
        title: "【更新】12/13から休止",
        url: "https://a.example/info",
        date: null,
      },
    ],
    baseline: false,
    observedAt: at("2026-12-12T03:00:00Z"),
  });
  assert.equal(next.newItems.length, 1);
});

test("SNSの投稿は本文の行で判定し、ハッシュタグだけの行は数えない", () => {
  assert.equal(
    isOperationPost("本日の営業は強風のため中止します\n#スキー場"),
    true,
  );
  assert.equal(isOperationPost("今日もいい天気☀️\n#オープン #スキー場"), false);
  assert.equal(isOperationPost(null), false);
  const item = socialPostItem({
    permalink: "https://www.instagram.com/p/abc/",
    caption: "\n【オープン延期のお知らせ】\n12/19に延期します",
    postedAt: at("2026-12-10T16:00:00Z"),
  });
  assert.equal(item.title, "【オープン延期のお知らせ】");
  assert.equal(item.date, "2026-12-11");
  assert.equal(item.source, "instagram");
});

test("間が空いたスキー場は初めて見る扱い", () => {
  const now = at("2026-12-11T00:00:00Z");
  assert.equal(isFirstLook([null, undefined], now), true);
  assert.equal(isFirstLook([at("2026-11-20T00:00:00Z")], now), true);
  assert.equal(
    isFirstLook([at("2026-11-20T00:00:00Z"), at("2026-12-10T00:00:00Z")], now),
    false,
  );
});

test("待っている変化へ項目を足すとき、同じ項目は重ねない", () => {
  const merged = mergeChangeItems(items.slice(0, 1), [
    items[0],
    { ...items[1], text: "本文", source: "instagram" },
  ]);
  assert.equal(merged.length, 2);
  assert.deepEqual(readChangeItems(merged)[1], {
    ...items[1],
    text: "本文",
    source: "instagram",
  });
});

test("営業の見出しのすぐ下の、日付だけの行が変わったら変化にする", () => {
  const observedAt = new Date("2026-12-12T03:00:00Z");
  const first = diffComment({
    previousText: null,
    previousKeys: [],
    comment:
      "2026-2027年シーズン営業期間\n2026年12月26日(土曜日)から2027年3月7日(日曜日)",
    observedAt,
  });
  const next = diffComment({
    previousText:
      "2026-2027年シーズン営業期間\n2026年12月26日(土曜日)から2027年3月7日(日曜日)",
    previousKeys: first.seenKeys,
    comment:
      "2026-2027年シーズン営業期間\n2027年1月9日(土曜日)から2027年3月7日(日曜日)",
    observedAt,
  });
  assert.deepEqual(next.relevantLines, [
    "2027年1月9日(土曜日)から2027年3月7日(日曜日)",
  ]);
});

test("営業の見出しの下でも、取得した日の日付しか無い行は変化にしない", () => {
  const first = diffComment({
    previousText: null,
    previousKeys: [],
    comment: "本日の営業について\n12月12日(土) 晴れ 気温-3℃",
    observedAt: new Date("2026-12-12T03:00:00Z"),
  });
  const next = diffComment({
    previousText: "本日の営業について\n12月12日(土) 晴れ 気温-3℃",
    previousKeys: first.seenKeys,
    comment: "本日の営業について\n12月13日(日) くもり時々雪 気温-5℃",
    observedAt: new Date("2026-12-13T03:00:00Z"),
  });
  assert.deepEqual(next.relevantLines, []);
});
