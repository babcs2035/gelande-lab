/**
 * カメラの印の絵（レンズが右＝東を向いたビデオカメラ）。
 * 向きのあるカメラは、この絵をレンズが向きの方へ来るよう回す。
 */
export const cameraGlyph = (size: number) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m16 13 5.223 3.482a.5.5 0 0 0 .777-.416V7.87a.5.5 0 0 0-.752-.432L16 10.5"/><rect x="2" y="6" width="14" height="12" rx="2"/></svg>`;

/**
 * 絵を回す角度（度、画面上で時計回り）。向きは北0の時計回りで、地図が回っていればその分を戻す。
 * 向きの無いカメラは回さない。
 */
export const glyphRotation = (heading: number | null, mapBearing: number) =>
  heading === null ? 0 : heading - 90 - mapBearing;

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
