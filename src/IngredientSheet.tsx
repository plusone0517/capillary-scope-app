// 個別の判定とは分け、食材と使い方を先に紹介する。購入先や用量は案内しない。
const foods = [
  {
    food: "さば・いわし",
    topic: "オメガ3脂肪酸（EPA・DHA）",
    dish: "さばの水煮缶をトマトと一緒に煮ると、手軽に魚の主菜が作れます。",
    note: "さばやいわしの脂に含まれるEPA・DHAは、血液中の中性脂肪との関係が研究されています。中性脂肪の値は血液検査で確認します。",
    source: "米国国立衛生研究所　栄養補助食品局　Omega-3 Fatty Acids",
  },
  {
    food: "オートミール",
    topic: "オーツ麦β-グルカン",
    dish: "だしでやわらかく煮て、卵とねぎを加えると、和風のおかゆになります。",
    note: "オーツ麦に含まれる水溶性の食物繊維です。複数の試験をまとめた研究で、LDLコレステロールの低下が報告されています。",
    source: "無作為化試験の統合研究　PMID 27724985",
  },
  {
    food: "純ココア",
    topic: "カカオフラバノール",
    dish: "少量のお湯で練ってから、温めた牛乳や豆乳を少しずつ注ぐと、なめらかに仕上がります。",
    note: "カカオに含まれるポリフェノールの一種で、加工方法によって含有量が変わります。腕の動脈が広がる反応についての研究と、指先の毛細血管の観察は別のものです。",
    source: "ココアの成分分析　PMID 18710243　／　無作為化試験の統合研究　PMID 31524216",
  },
  {
    food: "りんごとシナモン",
    topic: "セイロンシナモン（香辛料）",
    dish: "薄切りにしたりんごをフライパンで焼き、仕上げにシナモンを少し振ると香りが引き立ちます。",
    note: "セイロンシナモンはシナモンの一種です。研究で使われた品種や部位はさまざまで、血糖や指先の血流への効果は確立していません。",
    source: "米国国立補完統合衛生センター　Cinnamon",
  },
] as const;

const title = "身近な食品と含まれる成分";

export function IngredientSheet({ compact = false }: { compact?: boolean }) {
  if (compact) return <section className="ingredient-note" data-testid="ingredient-note">
    <b>参考　{title}</b>
    <p>さばの水煮（オメガ3）はトマト煮に、オートミール（オーツ麦β-グルカン）はおかゆに。純ココア（カカオフラバノール）は牛乳に溶かし、セイロンシナモンは焼きりんごの香りづけに使えます。</p>
  </section>;
  return <section className="ingredient-sheet" data-testid="ingredient-sheet" aria-label={`参考資料　${title}`}>
    <header><div>メディプロ医薬　／　参考資料</div><h2>{title}</h2>
      <p>普段の食事に取り入れやすい料理の例と、食材について分かっていることを紹介します。指先の血管の形や本数から、特定の栄養素が不足しているかどうかは分かりません。</p>
    </header>
    {foods.map(({ food, topic, dish, note, source }) => <article key={food}>
      <h3>{food}</h3>
      <p>{dish}</p>
      <p><strong>{topic}</strong>　{note}</p>
      <small>{source}</small>
    </article>)}
    <footer><b>服薬中の方へ</b>
      <p>サプリメントは薬の作用に影響することがあります。利用を考えている方は、成分表示とお薬手帳を医師や薬剤師に見せて相談してください。</p>
      <small>消費者庁「健康食品Ｑ＆Ａ」</small>
    </footer>
  </section>;
}
