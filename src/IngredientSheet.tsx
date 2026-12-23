// 一般向けの資料。観察値・形・顧客属性を受け取らず、購入先や用量を案内しない。
const ingredients=[
  ["オメガ3脂肪酸（EPA・DHA）","血液中の中性脂肪",
    "魚の脂に含まれます。EPA・DHAの摂取で中性脂肪が下がった研究があります。指先の血流速度から中性脂肪の値や必要量は分かりません。",
    "米国国立衛生研究所　栄養補助食品局　Omega-3 Fatty Acids"],
  ["カカオフラバノール","血管の広がりやすさ",
    "カカオに含まれるポリフェノールの一種です。腕の動脈が血流に応じて広がる反応を調べた研究があります。研究ごとに結果に幅があり、指先の毛細血管の本数が増えることを示したものではありません。",
    "無作為化試験の統合研究　PMID 31524216"],
  ["オーツ麦β-グルカン","LDLコレステロール",
    "オーツ麦に含まれる水溶性食物繊維です。複数の試験をまとめた研究でLDLコレステロールの低下が報告されています。LDLの値は血液検査で確認します。",
    "無作為化試験の統合研究　PMID 27724985"],
  ["セイロンシナモン","血糖などを研究中",
    "香辛料の一種です。シナモンの研究では品種や使用部位が異なります。ほかの品種の結果をそのまま当てはめることはできず、血糖や指先の血流に対する効果は確立していません。",
    "米国国立補完統合衛生センター　Cinnamon"]
] as const;
export function IngredientSheet({compact=false}:{compact?:boolean}) {
  if(compact)return <section className="ingredient-note" data-testid="ingredient-note">
    <b>参考　血管ケアとサプリ成分</b>　観察結果から摂取の必要性は判断できません。
    <p>オメガ3（EPA・DHA）は中性脂肪、カカオフラバノールは血管の広がり、オーツ麦β-グルカンはLDLコレステロールについて研究されています。セイロンシナモンの血流への効果は未確立です。</p>
  </section>;
  return <section className="ingredient-sheet" data-testid="ingredient-sheet" aria-label="参考資料　血管ケアとサプリ成分">
    <header><div>メディプロ医薬　／　参考資料</div><h2>血管ケアとサプリ成分</h2>
      <p>研究で調べた項目は、成分ごとに異なります。撮影した血管の形や本数から、特定の成分の不足やサプリメントの必要性を判断することはできません。</p>
    </header>
    {ingredients.map(([name,topic,description,source])=><article key={name}>
      <div><h3>{name}</h3><strong>{topic}</strong></div>
      <p>{description}</p><small>{source}</small>
    </article>)}
    <footer><b>服薬中の方へ</b><p>薬とサプリメントの組み合わせによっては、薬の作用に影響します。使い始める前に、商品の成分表示とお薬手帳を医師や薬剤師に見せて相談してください。</p>
      <small>消費者庁「健康食品Ｑ＆Ａ」</small></footer>
  </section>;
}
