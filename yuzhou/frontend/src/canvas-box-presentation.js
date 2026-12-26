// Physical units are canvas pixels. Zoom is applied once by the world, after layout.
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
const rounded=n=>Math.round(n*100)/100;

/** The wide, shallow case is common in the timeline. Giving status its own column
 * leaves the whole left side for two legible lines instead of three tiny rows. */
export function boxCardMetrics(w,h,exposed=h,titleUnits=0){
  const split=w>=460&&w/h>=4.25&&h<=166;
  // Grow into the freed third row gradually when status moves to the side.
  const blend=clamp(Math.min((w-460)/90,(w/h-4.25)/.8,(166-h)/20),0,1);
  const extent=Math.sqrt(w*h);
  const ideal=5.6+extent*.077;
  const heightLimit=h*(.181+.119*blend);
  const base=clamp(Math.min(ideal,heightLimit,1.74*Math.sqrt(w),exposed*.54),14,56);
  // If a few characters would be orphaned, tighten gently before adding a line.
  const trim=w>=225?5.2:3.82;
  const fits=(w-3)/(titleUnits+trim);
  const wrap=!split&&exposed>=h&&fits<base*.9&&h>=base*6.25;
  const target=wrap?(w-3)/(Math.ceil(titleUnits/2)+trim):fits;
  const title=Math.max(14,clamp(target,base*.9,base));
  const body=clamp(title*.71+1.3,12,38);
  const meta=clamp(title*.54+2.5,11,30);
  const icon=title*1.4;
  const padX=Math.min(w*.056,title*.97);
  const padY=Math.max(4,Math.min((exposed-icon-3)/2,title*.73,h*(split||wrap ? .066 : .092)));
  const heading=wrap?title*2.54:icon;
  const available=h-2-2*padY-heading-(split?0:meta*1.3);
  const gaps=split?1:2;
  const gap=Math.max(2,Math.min(title*(wrap ? .32 : .56),(available-1.46*body-2)/gaps));
  const lines=Math.max(1,Math.floor((available-gaps*gap-1)/(body*1.46)));
  return {
    title:rounded(title),body:rounded(body),meta:rounded(meta),icon:rounded(icon),
    padX:rounded(padX),padY:rounded(padY),gap:rounded(gap),lines,split,wrap
  };
}

/** A card's CSS origin is its centre. Invert both its previous dimensions and
 * the parent's FLIP scale, preserving the old fan roll / perspective rotation. */
export function boxCardFrom(old,item,previous,deck,scrollTop){
  const sx=previous.w/deck.w,sy=previous.h/deck.h;
  // An interrupted transition's matrix already includes translation. Keep it
  // intact so perspective/roll are not lost when a second preset is applied.
  const x=(16+(old.matrix?0:old.x)+old.w/2)/sx-16-item.w/2;
  const y=(62+(old.matrix?0:old.y)+old.h/2-previous.top)/sy-62-item.h/2+scrollTop;
  const angle=old.matrix||(old.transform==='none'?'':old.transform);
  return `translate3d(${x}px,${y}px,0) scale(${1/sx},${1/sy}) ${angle} scale(${old.w/item.w},${old.h/item.h})`;
}
