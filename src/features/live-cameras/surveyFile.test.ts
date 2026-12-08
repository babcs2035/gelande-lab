import assert from "node:assert/strict";
import test from "node:test";
import { liveCameraSurveyFileSchema, surveyFileToReplace } from "./surveyFile";

const base = {
  resortId: "example-kogen",
  checkedAt: "2026-12-07",
  status: "found",
  searchedPages: ["https://example.com/", "https://example.com/live/"],
  policy: {
    checkedUrls: ["https://example.com/policy/"],
    embed: "allowed",
  },
  cameras: [
    {
      name: "山頂",
      kind: "youtube",
      url: "https://www.youtube.com/watch?v=abcdefghijk",
      pageUrl: "https://example.com/live/",
      embedPolicy: "allowed",
      note: "第2クワッド山頂駅から山麓方向",
    },
  ],
};
const messages = (value: unknown) => {
  const parsed = liveCameraSurveyFileSchema.safeParse(value);
  return parsed.success ? [] : parsed.error.issues.map(issue => issue.message);
};

test("収集ファイルを、DBへ入れ替える形に直す", () => {
  const write = surveyFileToReplace(liveCameraSurveyFileSchema.parse(base));
  assert.equal(write?.resortId, "example-kogen");
  assert.equal(write?.editorId, "collect-ski-live-cameras");
  assert.deepEqual(write?.cameras[0], {
    name: "山頂",
    kind: "youtube",
    url: "https://www.youtube.com/watch?v=abcdefghijk",
    pageUrl: "https://example.com/live/",
    embedPolicy: "allowed",
    policyUrl: null,
    policyQuote: null,
    lat: null,
    lng: null,
    heading: null,
    note: "第2クワッド山頂駅から山麓方向",
  });
});

test("調べたが無いスキー場は空で入れ替え、調べきれていないスキー場は反映しない", () => {
  const none = liveCameraSurveyFileSchema.parse({
    ...base,
    status: "none",
    cameras: [],
  });
  assert.deepEqual(surveyFileToReplace(none)?.cameras, []);
  const unchecked = liveCameraSurveyFileSchema.parse({
    ...base,
    status: "unchecked",
    cameras: [],
    notes: ["サイトがメンテナンス中で開けなかった"],
  });
  assert.equal(surveyFileToReplace(unchecked), null);
  assert.ok(
    messages({ ...base, status: "unchecked", cameras: [] }).length > 0,
    "理由の無い未確認は通さない",
  );
});

test("規約で禁止のときは、禁止の文とページが要る", () => {
  const prohibited = {
    ...base.cameras[0],
    embedPolicy: "prohibited",
    policyUrl: "https://example.com/policy/",
    policyQuote: "ライブカメラの映像の転載を禁じます。",
  };
  assert.deepEqual(messages({ ...base, cameras: [prohibited] }), []);
  assert.ok(
    messages({
      ...base,
      cameras: [{ ...base.cameras[0], embedPolicy: "prohibited" }],
    }).length > 0,
  );
  // サイト全体で禁止なのに、埋め込みのままのカメラは通さない
  assert.ok(
    messages({
      ...base,
      policy: {
        ...base.policy,
        embed: "prohibited",
        url: "https://example.com/policy/",
        quote: "画像への直接リンクはお断りします。",
      },
    }).includes("サイトの規定で禁止なので prohibited にします。"),
  );
});

test("埋め込めない理由と、座標の出どころを書かせる", () => {
  assert.ok(
    messages({
      ...base,
      cameras: [{ ...base.cameras[0], embedPolicy: "unavailable" }],
    }).includes("埋め込めない理由を書きます。"),
  );
  assert.ok(
    messages({
      ...base,
      cameras: [{ ...base.cameras[0], lat: 36.1, lng: 138.1 }],
    }).includes("座標の出どころを書きます。"),
  );
  const withPosition = liveCameraSurveyFileSchema.parse({
    ...base,
    cameras: [
      {
        ...base.cameras[0],
        lat: 36.1,
        lng: 138.1,
        positionEvidence: "カメラのページの地図の印",
      },
    ],
  });
  assert.equal(surveyFileToReplace(withPosition)?.cameras[0].lat, 36.1);
});

test("向きは座標と一緒にだけ書け、0以上360未満", () => {
  assert.ok(
    messages({
      ...base,
      cameras: [{ ...base.cameras[0], heading: 90 }],
    }).includes("向きは座標と一緒に書きます。"),
  );
  const positioned = {
    ...base.cameras[0],
    lat: 36.1,
    lng: 138.1,
    positionEvidence: "配信サービスのデータ",
  };
  assert.equal(
    liveCameraSurveyFileSchema.safeParse({
      ...base,
      cameras: [{ ...positioned, heading: 360 }],
    }).success,
    false,
  );
  const parsed = liveCameraSurveyFileSchema.parse({
    ...base,
    cameras: [{ ...positioned, heading: 225 }],
  });
  assert.equal(surveyFileToReplace(parsed)?.cameras[0].heading, 225);
});
