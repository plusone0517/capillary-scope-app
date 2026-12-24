// お客様に見せる「説明と同意」の文面（画面に出して、その場で選んでもらう）。
//
// - 文面を変えたら、必ず consent.ts の CONSENT_FORM_VERSION を上げる
//   （どの文面への同意かを、記録から追えるようにするため）。
// - AIのサービスについての記述（学習に使われない・一定の期間の保存）は、各社の公開資料で確かめた内容。
//   OpenAI：2026-11-29（API は学習に使わない・最長30日）。Google Gemini：2026-12-01（支払いを登録した使い方は
//   製品の改善に使わない・一定の期間の記録。無料の枠は改善に使うので、アプリは有料のキーだけ受け付ける）。
//   Anthropic：2026-12-01（商用の規約で学習に使わない・原則30日で消す。規約違反の疑いは90日）。
//   規約は変わりうるので、版を上げるときに確かめ直す。
//   また、事業者の管理画面で「データの共有」を有効にしていないことが前提。
// - 法律の当てはめ（海外の事業者へ画像を送ることの扱いなど）は、
//   専門家の確認がまだ済んでいない。

import type { ConsentState } from "./consent";

export const CONSENT_RETENTION = "永久" as const;
export type ConsentOffice={salonId:string|null;name:string;contact:string;retention:typeof CONSENT_RETENTION};

export function officeFor(ids:unknown,shop?:{name?:unknown;reportIssuer?:{phone?:unknown}}):ConsentOffice|null {
  if(!Array.isArray(ids))return null;
  if(ids.length===0)return {salonId:null,name:"メディプロ医薬株式会社",contact:"担当窓口",retention:CONSENT_RETENTION};
  if(ids.length!==1||typeof ids[0]!=="string"||!/^[A-Za-z0-9_-]{1,128}$/.test(ids[0]))return null;
  const name=typeof shop?.name==="string"?shop.name.trim():"";
  const phone=shop?.reportIssuer?.phone;
  if(!name)return null;
  return {salonId:ids[0],name,contact:typeof phone==="string"&&phone.trim()&&phone.length<=30?phone.trim():"受付",retention:CONSENT_RETENTION};
}

export type ConsentSection = {
  title: string;
  paragraphs?: string[];
  bullets?: string[];
};

/** 説明の本文（上から順に読む）。 */
export function consentSections(office:ConsentOffice): ConsentSection[] {
  return [
    {
      title: "この観察について",
      paragraphs: [
        "指先（爪の生えぎわ）の毛細血管、肌、頭皮をスコープで観察し、画像と本数などを記録します（その日に観察したものだけです）。病気の診断や治療を行うものではありません。気になる所見があったときは、医療機関の受診をご案内することがあります。",
      ],
    },
    {
      title: "記録する内容",
      bullets: [
        "お名前、ふりがな、生年月日、性別、会員番号",
        "電話番号、メールアドレス、住所（ご登録いただいた場合だけ）と、スタッフが残す応対のメモ",
        "指先の毛細血管の画像と動画、肌・頭皮の画像",
        "本数などの計測値、血管の形の所見、肌・頭皮の様子の所見",
        "撮影したときの条件（撮影した指、室温、安静にした時間など）と観察日",
      ],
    },
    {
      title: "記録の使いみち",
      paragraphs: [
        "ご本人の経過を比べ、レポートをお渡しし、ご来店のご案内やご連絡をするために使います。この目的のほかに使うのは、下の3つの項目で同意をいただいた場合だけです。",
      ],
    },
    {
      title: "記録の保管",
      paragraphs: [
        `${office.name}が記録を管理します。保管期間は${office.retention}です。期間を定めて自動的に削除することはありません。`,
        "記録は日本国内のサーバーに保管します。この店舗の登録スタッフと、システムを開発・管理するメディプロ医薬株式会社の担当者が取り扱います。",
        "利用する必要がなくなった記録は、法令上の保管義務などを確認したうえで、速やかな削除に努めます。記録の削除や同意の取り消しは、下記の窓口にご相談ください。",
      ],
    },
    {
      title: "AIによる解析",
      paragraphs: ["血管の形を分類する参考として、AIのサービスを使います。"],
      bullets: [
        "送るのは、画像と、形や本数などの所見です。お名前、生年月日、会員番号は送りません。",
        "AIのサービスは、この店舗が契約しているアメリカ合衆国の会社（OpenAI社・Google社・Anthropic社のいずれか）のものです。日本の外で処理されることがあります。",
        "送った内容は、AIの学習には使われない契約で使います。不正な利用を見張るため、AIのサービスの側に一定の期間（多くは30日ほど）保存されることがあります。",
        "AIが出すのは候補です。記録に残す内容は、スタッフが確かめて決めます。",
        "同意されない場合は、AIを使わずに観察を行います。",
      ],
    },
    {
      title: "同意は自由です",
      bullets: [
        "どの項目も、同意されなくても、観察とレポートは同じように受けられます。",
        "同意は、あとから取り消せます。取り消したあとは、新しく使うことはしません。",
        "すでに公開した資料や、まとめ終えた研究の結果からは、取り除けないことがあります。",
      ],
    },
    {
      title: "ご自分の記録とお問い合わせ",
      paragraphs: [
        `記録の閲覧・訂正・削除、同意の取り消しは、${office.name}（${office.contact}）にお申し出ください。`,
      ],
    },
  ];
}

/** 選んでもらう3つの項目の文面。 */
export const CONSENT_QUESTIONS = {
  aiAnalysis: {
    title: "A. AIによる解析のために、画像と所見を送ること",
    notes: [] as string[],
  },
  caseUse: {
    title: "B. 事例として紹介すること",
    // 2026-12-01、ユーザーの指示「同意は一括で、同意ボタン1つ。詳細に分けなくていい」。一括の同意では、紹介は施設の中だけ。
    notes: ["画像・計測値・経過を、この施設の中（スタッフの研修、来店された方へのご説明）で、事例として紹介することがあります。"],
    options: {
      internal: "施設の中だけ（スタッフの研修、来店された方へのご説明）",
      anonymous: "お名前など個人が分かる情報を外して、施設の外でも（資料、ホームページ、講座など）",
      declined: "同意しません",
    },
  },
  futureResearch: {
    title: "C. 将来の研究に使うこと",
    notes: [
      "将来、毛細血管・肌・頭皮と健康の関係を調べる研究に、記録を使わせていただくことがあります。そのときは次のことを守ります。",
      "・倫理審査委員会の承認を受けた研究に限ります。",
      "・お名前など個人が分かる情報を外した形で使います。",
      "・研究を始める前に内容をお知らせし、使ってほしくない方は断ることができます。",
    ],
  },
} as const;

/**
 * レポートに載せる「同意の記録」。お客様が選んだ内容を、選んだときと同じ言葉で出す。
 * 3項目とも未確認（同意の確認をしていない回）のときは空を返し、レポートにはこの項目を出さない。
 */
export function consentReportRows(c: ConsentState): { label: string; value: string }[] {
  if (
    c.aiAnalysis === "unconfirmed" &&
    c.caseUse === "unconfirmed" &&
    c.futureResearch === "unconfirmed"
  ) {
    return [];
  }
  const yesNo = (a: ConsentState["aiAnalysis"]): string =>
    a === "granted" ? "同意します" : a === "declined" ? "同意しません" : "まだ確認していません";
  const caseValue =
    c.caseUse === "granted"
      ? CONSENT_QUESTIONS.caseUse.options[c.caseScope ?? "internal"]
      : c.caseUse === "declined"
        ? CONSENT_QUESTIONS.caseUse.options.declined
        : "まだ確認していません";
  return [
    { label: "AIによる解析のために、画像と所見を送ること", value: yesNo(c.aiAnalysis) },
    { label: "事例として紹介すること", value: caseValue },
    { label: "将来の研究に使うこと", value: yesNo(c.futureResearch) },
  ];
}

/** レポートに載せる、確かめ方の一文。 */
export function consentMethodText(method: ConsentState["method"]): string {
  return method === "screen"
    ? "説明を画面でご覧いただき、その場で選んでいただきました。"
    : "スタッフが記録しました。";
}
