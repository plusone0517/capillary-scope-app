// Decode in presentation order. Seeking an HTML video element can return the
// adjacent frame, especially at a frame boundary. Never assign the requested
// seek time to a decoded frame. Use its own timestamp and deduplicate by time.
import {Input, BlobSource, MP4, QTFF, WEBM, MATROSKA, VideoSampleSink} from "mediabunny";

export async function timedFrames(blob:Blob,video:HTMLVideoElement,ctx:CanvasRenderingContext2D,
  count:number,active:()=>boolean,consume:(time:number)=>void,progress:(percent:number)=>void){
  const input=new Input({source:new BlobSource(blob),formats:[MP4,QTFF,WEBM,MATROSKA]});
  let timer:ReturnType<typeof setTimeout>|undefined;
  const watchdog=()=>{
    clearTimeout(timer);
    timer=setTimeout(()=>input.dispose(),10000);
  };
  try{
    watchdog();
    const track=await input.getPrimaryVideoTrack();
    if(!track || !await track.canDecode())return false;
    const first=await track.getFirstTimestamp();
    if(!Number.isFinite(first))return false;
    const duration=video.duration;
    const targets=Array.from({length:count},(_,i)=>first+duration*((i+.5)/count));
    const sink=new VideoSampleSink(track);
    let previous=-Infinity,i=0;
    for await (const sample of sink.samplesAtTimestamps(targets)){
      try {
        if(!active())return false;
        if(++i%15===0){watchdog();progress(Math.round(i/count*100));}
        if(!sample)continue;
        if(sample.displayWidth!==video.videoWidth||sample.displayHeight!==video.videoHeight)
          throw new Error("動画の向きまたは大きさを確認してください。");
        const t=sample.timestamp-first;
        if(t===previous)continue;
        if(!Number.isFinite(t)||t<0||t<previous||t>duration)throw new Error("動画のコマ時刻を確認してください。");
        sample.draw(ctx,0,0,ctx.canvas.width,ctx.canvas.height);
        consume(t);
        previous=t;
      } finally {sample?.close();}
    }
    return i===count && previous!==-Infinity;
  } finally {
    clearTimeout(timer);
    input.dispose();
  }
}
