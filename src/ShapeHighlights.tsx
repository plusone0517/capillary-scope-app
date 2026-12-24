import type { ObservationRecord as Visit } from "./api";
import { CountedImage } from "./CountedImage";
import { PatternDiagram } from "./PatternDiagram";
import { patternNumberByCode } from "./patterns";
import { evidencePhoto } from "./ScopeViewer";
import { combinedComment, orderedShapes, shapeComments, shareText, type ShapeRecord } from "./shapeComments";
import { followLabel, shapeNotes } from "./shapeReading";
import "./shapeHighlights.css";

export function ShapeExplanation({code}:{code:string}){
  const [why,body,comment]=shapeComments[code]!;
  return <dl className="sh-reading">
    <div><dt>なぜ？</dt><dd>{why}</dd></div>
    <div><dt>体との関係</dt><dd>{body}</dd></div>
    <div><dt>コメント</dt><dd>{comment}</dd></div>
  </dl>;
}

export function ShapeSummary({obs,shapes=orderedShapes(obs)}:{obs:Visit;shapes?:ShapeRecord[]}){
  const summary=combinedComment(obs,shapes);
  return summary ? <div className="sh-overall r-keep" data-testid="shape-summary">
    <strong>総合コメント</strong><p>{summary}</p>
  </div> : null;
}

export function ShapeHighlights({obs,shapes,extended=false}:{obs:Visit;shapes:ShapeRecord[];extended?:boolean}){
  const selected=shapes.slice(0,3);
  const hasRate=selected.some(s=>s.match);
  return <section className="sh-section" aria-label="今回の形とコメント">
    <div className="sh-title">
      <strong>{shapes.length>3 ? "主な３種類" : "今回の血管の形"}</strong>
      {hasRate && <span>割合は、その形が写った画像の割合です。動画の場面を含むことがあります。</span>}
    </div>
    {selected.map(({code,match})=>{
      const number=patternNumberByCode[code];
      const name=shapeNotes[code][0];
      const photo=match && evidencePhoto(obs,code);
      const location=photo?.point;
      const point=location && [location.x,location.y].every(v=>Number.isFinite(v)&&v>=0&&v<=100) ? location : null;
      return <article className="tp-key sh-shape" key={code} data-shape={code}>
        <header><h3>No.{number}　{name}</h3><span>{followLabel(code)}</span>
          {match && <strong>{shareText(match)}</strong>}
        </header>
        <section className="sh-line">
          <div className="sh-pictures">
            <figure className="rp-numbered-diagram">
              <PatternDiagram code={code} title={name+"の模式図"}/>
              <figcaption>模式図　No.{number}</figcaption>
            </figure>
            {photo?.url ? <div className="sh-shot">
              <CountedImage src={photo.url} alt={name+"の照合画像"} measurement={null}>
                {point && <span aria-hidden="true" className="sv-ring" style={{left:point.x+"%",top:point.y+"%"}}/>}
              </CountedImage>
              <span>{photo.title}{photo.zoom && "　"+photo.zoom}</span>
            </div> : <span className="sh-only">形の記録のみ</span>}
          </div>
          <ShapeExplanation code={code}/>
        </section>
      </article>;
    })}
    {shapes.length>3 && <p className="sh-more">ほか{shapes.length-3}種類。{extended?"巻末の図で「今回」と記しています。":"すべての形は全文版に載せています。"}</p>}
    <ShapeSummary obs={obs} shapes={shapes}/>
  </section>;
}
