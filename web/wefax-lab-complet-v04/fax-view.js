/* V0.5c - Vue WEFAX. Ne transforme jamais les octets du PNG ni les lignes reçues.
 * Le canvas brut est affiché en CSS rotate lorsque cela est demandé.
 * Résistant aux changements de taille du canvas pendant la réception.
 */
export function createFaxView({image, scroll, paper, orientation, getLineCount}) {
  let raf=0;
  const media = matchMedia('(orientation: landscape) and (max-height: 650px)');
  function angle() {
    const requested=orientation.value;
    return requested==='auto' ? (media.matches?-90:0) : Number(requested);
  }
  function update(){
    raf=0;
    const active=getLineCount()>0 && image.style.display!=='none';
    const a=active?angle():0;
    if(a!==-90 && a!==90){
      paper.classList.remove('is-rotated');
      paper.style.removeProperty('width');
      paper.style.removeProperty('height');
      image.style.removeProperty('position');
      image.style.removeProperty('width');
      image.style.removeProperty('height');
      image.style.removeProperty('max-width');
      image.style.removeProperty('transform');
      image.style.removeProperty('transform-origin');
      return;
    }
    const W=image.width, H=image.height;
    // On privilégie la largeur disponible, mais évite l'agrandissement
    // absurde lorsqu'une transmission n'a encore que quelques lignes.
    const zoomed=scroll.classList.contains('zoomed');
    const maxWidth=Math.max(1,scroll.clientWidth-6);
    const scale=zoomed?1:Math.min(1.0,maxWidth/H);
    const rotatedWidth=H*scale,rotatedHeight=W*scale;
    paper.classList.add('is-rotated');
    paper.style.width=`${rotatedWidth}px`;
    paper.style.height=`${rotatedHeight}px`;
    image.style.width=`${W*scale}px`;
    image.style.height=`${H*scale}px`;
    image.style.maxWidth='none';
    image.style.position='absolute';
    image.style.transformOrigin='0 0';
    // Transform appliqué de droite à gauche : rotation puis translation.
    image.style.transform = a===-90
      ? `translateY(${rotatedHeight}px) rotate(-90deg)`
      : `translateX(${rotatedWidth}px) rotate(90deg)`;
  }
  function refresh(){
    if(raf) return;
    raf=requestAnimationFrame(update);
  }
  orientation.addEventListener('change',refresh);
  window.addEventListener('resize',refresh,{passive:true});
  window.addEventListener('orientationchange',refresh,{passive:true});
  if(media.addEventListener) media.addEventListener('change',refresh);
  else if(media.addListener) media.addListener(refresh);
  const obs=typeof ResizeObserver!=='undefined'?new ResizeObserver(refresh):null;
  obs?.observe(scroll);
  refresh();
  return {refresh};
}
