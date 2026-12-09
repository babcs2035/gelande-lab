const SVG_ATTRIBUTES =
  'xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"';

/** 向きのあるカメラの絵（レンズが右＝東を向いたビデオカメラ）。レンズが向きの方へ来るよう回す */
const VIDEO_CAMERA_PATHS =
  '<path d="m16 13 5.223 3.482a.5.5 0 0 0 .777-.416V7.87a.5.5 0 0 0-.752-.432L16 10.5"/><rect x="2" y="6" width="14" height="12" rx="2"/>';
/** 向きの無いカメラの絵（正面を向いたカメラ）。向きを示さないので回さない */
const STILL_CAMERA_PATHS =
  '<path d="M13.997 4a2 2 0 0 1 1.76 1.05l.486.9A2 2 0 0 0 18.003 7H20a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h1.997a2 2 0 0 0 1.759-1.048l.489-.904A2 2 0 0 1 10.004 4z"/><circle cx="12" cy="13" r="3"/>';

type GlyphKind = "video" | "still";
const glyphKind = (heading: number | null): GlyphKind =>
  heading === null ? "still" : "video";

/** カメラの印の絵。向きのあるカメラはビデオカメラ、向きの無いカメラは正面のカメラ */
export const cameraGlyph = (size: number, heading: number | null) => {
  const kind = glyphKind(heading);
  const paths = kind === "video" ? VIDEO_CAMERA_PATHS : STILL_CAMERA_PATHS;
  return `<svg ${SVG_ATTRIBUTES} width="${size}" height="${size}" data-camera-glyph="${kind}">${paths}</svg>`;
};

/**
 * 絵を回す角度（度、画面上で時計回り）。向きは北0の時計回りで、地図が回っていればその分を戻す。
 * 向きの無いカメラは回さない。
 */
export const glyphRotation = (heading: number | null, mapBearing: number) =>
  heading === null ? 0 : heading - 90 - mapBearing;

/**
 * 印の中の絵を、向きの有無に合う絵に揃えてから、向きの方へ回す。
 * 管理画面で向きを付けた・外したときに、絵が入れ替わる。
 */
export const drawCameraGlyph = (
  container: HTMLElement,
  size: number,
  heading: number | null,
  mapBearing: number,
) => {
  let glyph = container.querySelector<SVGSVGElement>("svg[data-camera-glyph]");
  if (glyph?.dataset.cameraGlyph !== glyphKind(heading)) {
    const template = document.createElement("template");
    template.innerHTML = cameraGlyph(size, heading);
    const next = template.content.firstElementChild as SVGSVGElement;
    if (glyph) glyph.replaceWith(next);
    else container.prepend(next);
    glyph = next;
  }
  glyph.style.transform = `rotate(${glyphRotation(heading, mapBearing)}deg)`;
};

/** from から to を見た向き（度）。北が0で時計回り、0以上360未満の整数 */
export const bearingBetween = (
  from: { lat: number; lng: number },
  to: { lat: number; lng: number },
) => {
  const rad = Math.PI / 180;
  const lat1 = from.lat * rad;
  const lat2 = to.lat * rad;
  const dLng = (to.lng - from.lng) * rad;
  const angle = Math.atan2(
    Math.sin(dLng) * Math.cos(lat2),
    Math.cos(lat1) * Math.sin(lat2) -
      Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng),
  );
  return Math.round((angle / rad + 360) % 360) % 360;
};
