import type { ComposeMapPhoto } from "./composerEvents";

/**
 * 投稿の入力中に地図へ並べる写真の印。丸い写真の下に小さな足を付け、足の先が
 * その写真の場所を指す（印の下端を地点に合わせる）。入力している1枚は青い枠で
 * 大きく出す。公開後の投稿の印とは別物で、書く画面の間だけ出す。
 *
 * 位置は MapLibre の maplibregl-marker (position:absolute) に任せる。根の要素に
 * position を足すと地図の位置からずれるので、見た目は内側の要素に付ける。
 */
export function composePhotoMarkerElement(
  photo: ComposeMapPhoto,
  onSelect: (key: string) => void,
) {
  const button = document.createElement("button");
  button.type = "button";
  button.setAttribute(
    "aria-label",
    photo.selected ? "入力中の写真" : "この写真の入力に切り替える",
  );
  button.className =
    "cursor-pointer rounded-full outline-offset-2 focus-visible:outline-2 focus-visible:outline-blue-600";
  const body = document.createElement("span");
  body.className = "flex flex-col items-center drop-shadow-md";
  const frame = document.createElement("span");
  frame.className = photo.selected
    ? "flex size-12 items-center justify-center rounded-full bg-sky-600"
    : "flex size-10 items-center justify-center rounded-full bg-white";
  const image = document.createElement("img");
  image.src = photo.url;
  image.alt = "";
  image.draggable = false;
  image.className = photo.selected
    ? "size-10.5 rounded-full object-cover"
    : "size-9 rounded-full object-cover";
  frame.append(image);
  const foot = document.createElement("span");
  foot.className = photo.selected
    ? "-mt-1.5 size-3 rotate-45 bg-sky-600"
    : "-mt-1.5 size-2.5 rotate-45 bg-white";
  // 足を写真の枠の後ろへ回し、枠の丸みを欠けさせない
  foot.style.zIndex = "-1";
  body.style.isolation = "isolate";
  body.append(frame, foot);
  button.append(body);
  // 長押しで場所を置き直す操作と区別する（押して離しただけのときに切り替える）
  button.addEventListener("click", event => {
    event.stopPropagation();
    if (!photo.selected) onSelect(photo.key);
  });
  return button;
}
