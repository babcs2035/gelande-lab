"use client";

import {
  type ReactNode,
  startTransition,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { cn } from "@/lib/utils";

/** シートの3段。peek は見出しだけ、half は画面の半分、full は上端まで */
export type SheetSnap = "peek" | "half" | "full";

export const SHEET_SNAPS: readonly SheetSnap[] = ["peek", "half", "full"];

export const isSheetSnap = (value: unknown): value is SheetSnap =>
  typeof value === "string" && SHEET_SNAPS.includes(value as SheetSnap);

type Metrics = { height: number; half: number; peek: number };

/** これだけ指が動いたら、縦の操作か横の操作かを決める */
const TOUCH_SLOP = 4;
const MOUSE_SLOP = 3;
/** 全開で中身を先頭まで戻したあと、さらにこれだけ下げたらシートを動かし始める */
const HANDOFF_SLOP = 10;
/** これより速く払ったら、払った向きの隣の段へ送る（px/ms） */
const FLICK_VELOCITY = 0.25;
/** ゆっくり動かしても、これだけ動かしていれば隣の段へ送る */
const STEP_DISTANCE = 16;
/** 先頭にいる状態から、ホイールをこれだけ戻したら1段下げる */
const WHEEL_STEP_DISTANCE = 30;
const HALF_RATIO = 0.5;
const FALLBACK_PEEK = 64;
const SETTLE_TRANSITION = "transform 300ms cubic-bezier(0.32, 0.72, 0, 1)";

/** 触ってもシートを動かさないもの（自分で縦のドラッグを使う部品） */
const NO_DRAG_SELECTOR =
  '[data-sheet-no-drag], input[type="range"], [draggable="true"], .maplibregl-map';
/** 押せるもの。見出しだけの状態でここを押しても、シートは広げない */
const INTERACTIVE_SELECTOR =
  'a, button, input, select, textarea, label, summary, [role="button"], [role="tab"], [role="link"], [role="checkbox"], [role="switch"], [contenteditable="true"]';
const TEXT_INPUT_SELECTOR =
  'textarea, [contenteditable="true"], input:not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="button"]):not([type="submit"]):not([type="file"]):not([type="color"])';

/** 見えているシートを畳む関数。シートごとに1つ登録する */
const collapsers = new Set<() => void>();

/**
 * 見えているシートを、いますぐ畳む（地図を指で動かし始めたときに呼ぶ）。
 *
 * シートは React の更新を待たずにその場で動かす。地図を動かしている最中に
 * 画面全体の描き直しを挟むと、シートの動き出しが遅れ、地図も引っかかる。
 * 段の状態は、畳む動きが終わって指が離れてから伝える。
 */
export const collapseBottomSheets = () => {
  for (const collapse of collapsers) collapse();
};

/** 画面に触れている指の数。指が離れるまで、段の状態を伝えるのを待つのに使う */
let activeTouches = 0;
let isTrackingTouches = false;
const trackTouches = () => {
  if (isTrackingTouches || typeof window === "undefined") return;
  isTrackingTouches = true;
  const update = (event: TouchEvent) => {
    activeTouches = event.touches.length;
  };
  for (const type of ["touchstart", "touchend", "touchcancel"] as const)
    window.addEventListener(type, update, { capture: true, passive: true });
};

const toTransform = (offset: number) =>
  `translate3d(0, ${Math.round(offset * 100) / 100}px, 0)`;

const visibleHeight = (metrics: Metrics, snap: SheetSnap) =>
  snap === "full"
    ? metrics.height
    : snap === "half"
      ? metrics.half
      : metrics.peek;

const offsetOf = (metrics: Metrics, snap: SheetSnap) =>
  metrics.height - visibleHeight(metrics, snap);

type Props = {
  snap: SheetSnap;
  onSnapChange: (snap: SheetSnap) => void;
  /** 全開のときのシートの上端（CSS の長さ）。上に残す検索欄などの高さ */
  top: string;
  /** 別のシートを出している間。中身は破棄せず、見えなくするだけ */
  hidden?: boolean;
  /** シートの上端のすぐ上に浮かせる操作。シートと一緒に動く */
  above?: ReactNode;
  /**
   * 畳んだときに、見出し（`data-sheet-peek`）の下をさらに何 px 見せるか。
   * 続きがあると分かるよう、一覧の最初の行を少しだけ覗かせるのに使う。
   */
  peekExtra?: number;
  /**
   * 中段でも中身を縦に送れるようにする。地図を見ながら下の一覧や入力欄を
   * 送る画面（位置の修正・投稿）に使う。このときシートを動かすのは取っ手と見出しで、
   * 中身は中段の高さに収めて最後まで送れるようにする。
   */
  scrollAtHalf?: boolean;
  /**
   * シートが地図を隠している高さ。指で動かしている間は毎フレーム、
   * 段に収まったときは settled = true で呼ぶ。中段より上は中段の高さで頭打ち。
   * covered は、全開で地図がほぼ見えなくなっているか。
   */
  onInsetChange?: (inset: number, settled: boolean, covered: boolean) => void;
  /** 読み上げ用の名前 */
  label: string;
  className?: string;
  children: ReactNode;
};

/**
 * 地図の上に重ねる、3段の下シート（スマホ）。
 *
 * - 全開になるまでは中身を縦に送らず、指の動きでシートを動かす。
 *   全開では中身を送り、先頭まで戻してさらに下げるとシートが下がる。
 * - 払ったら払った向きの隣の段へ、ゆっくり離したら近い段へ収まる。
 * - 畳んだ状態は、何もない所を押しても中段へ広がる。ボタンはそのボタンだけが働き、
 *   `data-sheet-raise` を付けた操作（並び替え・タブなど、中身を見るための操作）は
 *   その操作をしつつ中段へ広がる。
 * - 畳んだときの高さは、中の `data-sheet-peek` を付けた要素の下端で決まる。
 * - 動かすのは transform だけで、中身の大きさは変えない。
 *   中身は常に全開の高さで組まれるので、縦の中央寄せは使わない。
 */
export const BottomSheet = ({
  snap,
  onSnapChange,
  top,
  hidden = false,
  above,
  peekExtra = 0,
  scrollAtHalf = false,
  onInsetChange,
  label,
  className,
  children,
}: Props) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const safeAreaRef = useRef<HTMLDivElement>(null);
  const observerRef = useRef<ResizeObserver | null>(null);
  const peekElementRef = useRef<Element | null>(null);
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  /** 取っ手を押したときに1段進める（その場で動かしてから状態を伝える） */
  const stepRef = useRef<(() => void) | null>(null);
  // いまの段で、中身を縦に送れるか（送れる間は、中身の上の指の動きは中身に渡す）
  const scrollsContent = snap === "full" || (scrollAtHalf && snap === "half");
  const latest = useRef({
    snap,
    metrics,
    hidden,
    scrollsContent,
    onSnapChange,
    onInsetChange,
  });
  latest.current = {
    snap,
    metrics,
    hidden,
    scrollsContent,
    onSnapChange,
    onInsetChange,
  };

  const measure = useCallback(() => {
    const root = rootRef.current;
    if (!root) return;
    const height = root.offsetHeight;
    if (!height) return;
    const marker = root.querySelector<HTMLElement>("[data-sheet-peek]");
    const markerRect = marker?.getBoundingClientRect();
    // シート自身が動いていても、同じだけ動く要素どうしの差なので変わらない
    const markerBottom =
      markerRect && markerRect.height > 0
        ? markerRect.bottom - root.getBoundingClientRect().top
        : FALLBACK_PEEK;
    const safeBottom = safeAreaRef.current?.offsetHeight ?? 0;
    const half = Math.min(height, Math.round(window.innerHeight * HALF_RATIO));
    const peek = Math.min(
      half,
      Math.ceil(markerBottom + peekExtra + safeBottom),
    );
    setMetrics(previous =>
      previous?.height === height &&
      previous.half === half &&
      previous.peek === peek
        ? previous
        : { height, half, peek },
    );
  }, [peekExtra]);

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const observer = new ResizeObserver(measure);
    observerRef.current = observer;
    observer.observe(root);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      observerRef.current = null;
      peekElementRef.current = null;
      window.removeEventListener("resize", measure);
    };
  }, [measure]);

  // 中身が入れ替わると見出しの要素も替わる（詳細 → コース詳細など）ので、毎回確かめる
  useLayoutEffect(() => {
    const root = rootRef.current;
    const observer = observerRef.current;
    if (!root || !observer) return;
    const marker = root.querySelector("[data-sheet-peek]");
    if (marker !== peekElementRef.current) {
      if (peekElementRef.current) observer.unobserve(peekElementRef.current);
      if (marker) observer.observe(marker);
      peekElementRef.current = marker;
    }
    measure();
  });

  // 段に収まった高さを地図へ知らせる。描画前に知らせて、同じ更新で走る
  // 地図の寄せ（スキー場を選んだ直後など）が新しい高さを使えるようにする
  useLayoutEffect(() => {
    if (hidden || !metrics) return;
    latest.current.onInsetChange?.(
      Math.min(visibleHeight(metrics, snap), metrics.half),
      true,
      snap === "full",
    );
  }, [hidden, metrics, snap]);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    type Gesture = {
      startX: number;
      startY: number;
      /** シートを動かし始めたときの指の位置と、シートの位置 */
      originY: number;
      base: number;
      startSnap: SheetSnap;
      mode: "pending" | "drag" | "scroll" | "ignore";
      scrollers: HTMLElement[];
      onHandle: boolean;
      /** 全開で中身が先頭に着いたときの指の位置 */
      topY: number | null;
      samples: { time: number; y: number }[];
    };
    let gesture: Gesture | null = null;
    let suppressClickUntil = 0;
    // 画面にはもう出しているが、React にはまだ伝えていない段
    let pendingSnap: SheetSnap | null = null;
    let syncTimer = 0;
    /** いま画面に出ている段 */
    const shownSnap = () => {
      if (pendingSnap !== null && pendingSnap === latest.current.snap)
        pendingSnap = null;
      return pendingSnap ?? latest.current.snap;
    };
    /** いま画面に出ている段で、中身を送れるか（先に畳んだ段では送れない） */
    const shownScrolls = () =>
      shownSnap() === latest.current.snap && latest.current.scrollsContent;
    // ホイール（トラックパッドの2本指）のひと続きの動き。慣性の分も含めて1回と数える
    let wheel = { lastTime: 0, startedAtTop: false, travel: 0, done: false };

    const currentOffset = () =>
      new DOMMatrixReadOnly(getComputedStyle(root).transform).m42;

    const scrollersOf = (target: Element) => {
      const scrollers: HTMLElement[] = [];
      for (
        let element: Element | null = target;
        element && element !== root;
        element = element.parentElement
      ) {
        if (!(element instanceof HTMLElement)) continue;
        if (element.scrollHeight <= element.clientHeight + 1) continue;
        const overflowY = getComputedStyle(element).overflowY;
        if (overflowY === "auto" || overflowY === "scroll")
          scrollers.push(element);
      }
      return scrollers;
    };
    const isAtTop = (scrollers: HTMLElement[]) =>
      scrollers.every(scroller => scroller.scrollTop <= 0);

    const startGesture = (
      target: Element,
      x: number,
      y: number,
    ): Gesture | null => {
      if (latest.current.hidden || !latest.current.metrics) return null;
      if (target.closest(NO_DRAG_SELECTOR)) return null;
      const scrollers = scrollersOf(target);
      return {
        startX: x,
        startY: y,
        originY: y,
        base: 0,
        startSnap: shownSnap(),
        mode: "pending",
        scrollers,
        // 取っ手・見出しと、送れる中身の外（名前の見出しなど）は、
        // 中身を送れる段でもシートを動かす
        onHandle:
          scrollers.length === 0 ||
          target.closest("[data-sheet-handle], [data-sheet-peek]") !== null,
        topY: null,
        samples: [],
      };
    };

    /**
     * @param originY シートの位置の基準にする指の位置。触り始めの位置を渡すと、
     *   向きを決めるまでに動いた分も取り戻して、指にぴったり付いてくる
     */
    const beginDrag = (active: Gesture, originY: number) => {
      active.mode = "drag";
      active.originY = originY;
      // 段へ収まる動きの途中でつかんでも、その位置から続ける
      active.base = currentOffset();
      active.samples = [];
      root.style.transition = "none";
      root.dataset.sheetDragging = "true";
    };

    const dragTo = (active: Gesture, y: number, time: number) => {
      const current = latest.current.metrics;
      if (!current) return;
      const lowest = current.height - current.peek;
      let offset = active.base + (y - active.originY);
      if (offset < 0) offset = 0;
      // 見出しより下へは、少しだけ付いてくる
      else if (offset > lowest) offset = lowest + (offset - lowest) * 0.2;
      root.style.transform = toTransform(offset);
      latest.current.onInsetChange?.(
        Math.min(current.height - offset, current.half),
        false,
        false,
      );
      active.samples.push({ time, y });
      if (active.samples.length > 8) active.samples.shift();
    };

    /**
     * 段へ収める。シートはここで直接動かし、段の状態はそのあと伝える。
     * @param deferState 状態を伝えるのを、動きが終わって指が離れるまで待つ
     */
    const settle = (target: SheetSnap, deferState = false) => {
      const current = latest.current.metrics;
      delete root.dataset.sheetDragging;
      if (!current) return;
      root.style.transition = SETTLE_TRANSITION;
      root.style.transform = toTransform(offsetOf(current, target));
      latest.current.onInsetChange?.(
        Math.min(visibleHeight(current, target), current.half),
        true,
        target === "full",
      );
      window.clearTimeout(syncTimer);
      pendingSnap = null;
      if (target === latest.current.snap) return;
      if (!deferState) {
        latest.current.onSnapChange(target);
        return;
      }
      pendingSnap = target;
      const sync = () => {
        if (pendingSnap !== target) return;
        if (activeTouches > 0) {
          syncTimer = window.setTimeout(sync, 150);
          return;
        }
        startTransition(() => {
          if (latest.current.snap !== target)
            latest.current.onSnapChange(target);
        });
      };
      syncTimer = window.setTimeout(sync, 330);
    };

    const endDrag = (active: Gesture) => {
      const current = latest.current.metrics;
      if (!current) return;
      const offset = currentOffset();
      const last = active.samples.at(-1);
      // 離す直前 100ms の速さ。指を止めてから離したら 0 に近い
      const first = last
        ? (active.samples.find(sample => last.time - sample.time <= 100) ??
          last)
        : undefined;
      const velocity =
        last && first && last.time > first.time
          ? (last.y - first.y) / (last.time - first.time)
          : 0;
      const positions = SHEET_SNAPS.map(position => ({
        snap: position,
        offset: offsetOf(current, position),
      }));
      let target: SheetSnap;
      if (Math.abs(velocity) >= FLICK_VELOCITY) {
        // 払った向きで、いまの位置の次にある段へ
        const beyond = positions.filter(position =>
          velocity < 0
            ? position.offset < offset - 1
            : position.offset > offset + 1,
        );
        target =
          (velocity < 0 ? beyond[0] : beyond.at(-1))?.snap ??
          (velocity < 0 ? "full" : "peek");
      } else {
        target = positions.reduce((nearest, position) =>
          Math.abs(position.offset - offset) < Math.abs(nearest.offset - offset)
            ? position
            : nearest,
        ).snap;
        const moved = offset - offsetOf(current, active.startSnap);
        if (target === active.startSnap && Math.abs(moved) >= STEP_DISTANCE) {
          const index = SHEET_SNAPS.indexOf(active.startSnap);
          target =
            SHEET_SNAPS[
              Math.max(
                0,
                Math.min(SHEET_SNAPS.length - 1, index + (moved < 0 ? 1 : -1)),
              )
            ];
        }
      }
      // 動かした直後に指が離れた場所のボタンが押されないようにする
      suppressClickUntil = performance.now() + 250;
      settle(target);
    };

    /** 指（またはマウス）が動いたとき。シートを動かしているあいだは true */
    const moveGesture = (
      active: Gesture,
      x: number,
      y: number,
      time: number,
      slop: number,
    ) => {
      if (active.mode === "pending") {
        const dx = x - active.startX;
        const dy = y - active.startY;
        if (Math.hypot(dx, dy) < slop) return false;
        // 横の操作（表やカルーセル）は中身に任せる
        if (Math.abs(dx) > Math.abs(dy)) {
          active.mode = "ignore";
          return false;
        }
        const canDrag =
          !shownScrolls() ||
          active.onHandle ||
          (dy > 0 && isAtTop(active.scrollers));
        if (canDrag) beginDrag(active, active.startY);
        else active.mode = "scroll";
      }
      if (active.mode === "scroll") {
        // 中身を先頭まで戻し、そのまま下げ続けたらシートを動かす
        if (!shownScrolls() || !isAtTop(active.scrollers)) {
          active.topY = null;
          return false;
        }
        if (active.topY === null || y < active.topY) active.topY = y;
        if (y - active.topY < HANDOFF_SLOP) return false;
        beginDrag(active, y);
      }
      if (active.mode !== "drag") return false;
      dragTo(active, y, time);
      return true;
    };

    const handleTouchStart = (event: TouchEvent) => {
      if (event.touches.length !== 1) {
        // 2本目の指が来たら、動かすのをやめて近い段へ収める
        if (gesture?.mode === "drag") endDrag(gesture);
        gesture = null;
        return;
      }
      const touch = event.touches[0];
      gesture =
        event.target instanceof Element
          ? startGesture(event.target, touch.clientX, touch.clientY)
          : null;
    };
    const handleTouchMove = (event: TouchEvent) => {
      if (!gesture || event.touches.length !== 1) return;
      const touch = event.touches[0];
      const dragging = moveGesture(
        gesture,
        touch.clientX,
        touch.clientY,
        event.timeStamp,
        TOUCH_SLOP,
      );
      // 中身のスクロールや画面の引っ張りに取られないようにする
      if (dragging && event.cancelable) event.preventDefault();
    };
    const handleTouchEnd = () => {
      if (gesture?.mode === "drag") endDrag(gesture);
      gesture = null;
    };

    // マウスでも指と同じ場所で動かせる。全開のあいだは中身の文字を選べるよう、
    // 取っ手と見出しだけで動かす
    let mouseGesture: Gesture | null = null;
    const handleMouseMove = (event: PointerEvent) => {
      if (!mouseGesture) return;
      const wasDragging = mouseGesture.mode === "drag";
      if (
        !moveGesture(
          mouseGesture,
          event.clientX,
          event.clientY,
          event.timeStamp,
          MOUSE_SLOP,
        )
      )
        return;
      event.preventDefault();
      if (wasDragging) return;
      // 動かし始めたら、押した場所から始まった文字の選択をやめる
      root.style.userSelect = "none";
      window.getSelection()?.removeAllRanges();
    };
    // 画像やリンクを掴むと、ブラウザーのドラッグ＆ドロップに取られてしまう
    const handleDragStart = (event: DragEvent) => {
      if (mouseGesture) event.preventDefault();
    };
    const handleMouseUp = () => {
      if (mouseGesture?.mode === "drag") endDrag(mouseGesture);
      mouseGesture = null;
      root.style.userSelect = "";
      window.removeEventListener("pointermove", handleMouseMove);
      window.removeEventListener("pointerup", handleMouseUp);
      window.removeEventListener("pointercancel", handleMouseUp);
    };
    const handlePointerDown = (event: PointerEvent) => {
      if (event.pointerType !== "mouse" || event.button !== 0) return;
      if (!(event.target instanceof Element)) return;
      mouseGesture = startGesture(event.target, event.clientX, event.clientY);
      if (!mouseGesture) return;
      // 送れる中身の上では、文字を選べるようにシートを動かさない
      if (!mouseGesture.onHandle && shownScrolls()) {
        mouseGesture = null;
        return;
      }
      window.addEventListener("pointermove", handleMouseMove);
      window.addEventListener("pointerup", handleMouseUp);
      window.addEventListener("pointercancel", handleMouseUp);
    };

    const handleClickCapture = (event: MouseEvent) => {
      if (performance.now() >= suppressClickUntil) return;
      event.preventDefault();
      event.stopPropagation();
    };
    // 畳んでいる間の押し方。
    // - 何もない所を押したら、中段へ広げる
    // - ボタン（閉じる・お気に入り・スキー場の行など）は、そのボタンだけが働く
    // - 中身を見るための操作（並び替え・タブ・地方の開閉。`data-sheet-raise`）は、
    //   その操作をしつつ中段へ広げる
    const handleClick = (event: MouseEvent) => {
      if (shownSnap() !== "peek" || event.defaultPrevented) return;
      if (!(event.target instanceof Element)) return;
      if (event.target.closest("[data-sheet-above]")) return;
      if (
        !event.target.closest("[data-sheet-raise]") &&
        event.target.closest(INTERACTIVE_SELECTOR)
      )
        return;
      settle("half");
    };
    // ホイールでも指と同じ決まりで動かす。ひと続きの動きで進むのは1段だけ。
    // - 中身を送れない段: 送る向き（下へ）で1段広げる
    // - 中身を送れる段: 先頭にいる状態から戻る向き（上へ）に回したら1段下げる。
    //   中身を送っている途中で先頭に着いただけ（慣性）では下げない
    const handleWheel = (event: WheelEvent) => {
      if (latest.current.hidden) return;
      if (!(event.target instanceof Element)) return;
      if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
      // 中身を送れない段では、ホイールでも中身を送らせない
      if (!shownScrolls() && event.cancelable) event.preventDefault();
      if (event.timeStamp - wheel.lastTime > 200)
        wheel = {
          lastTime: event.timeStamp,
          startedAtTop: isAtTop(scrollersOf(event.target)),
          travel: 0,
          done: false,
        };
      wheel.lastTime = event.timeStamp;
      if (wheel.done) return;
      wheel.travel += event.deltaY;
      const scrolls = shownScrolls();
      const index = SHEET_SNAPS.indexOf(shownSnap());
      if (!scrolls && wheel.travel > 0) {
        wheel.done = true;
        settle(SHEET_SNAPS[index + 1] ?? "full");
        return;
      }
      if (
        scrolls &&
        wheel.startedAtTop &&
        wheel.travel < -WHEEL_STEP_DISTANCE
      ) {
        wheel.done = true;
        settle(SHEET_SNAPS[index - 1] ?? "peek");
      }
    };
    // 文字を打つ欄は、キーボードに隠れないよう全開にしてから使う
    const handleFocusIn = (event: FocusEvent) => {
      if (shownSnap() === "full" || latest.current.hidden) return;
      if (
        event.target instanceof Element &&
        event.target.matches(TEXT_INPUT_SELECTOR)
      )
        settle("full");
    };

    // 地図を動かし始めたときに、外からいますぐ畳む
    const collapse = () => {
      if (latest.current.hidden || !latest.current.metrics) return;
      if (gesture?.mode === "drag" || mouseGesture?.mode === "drag") return;
      if (shownSnap() === "peek") return;
      settle("peek", true);
    };
    collapsers.add(collapse);
    trackTouches();
    stepRef.current = () => {
      const shown = shownSnap();
      settle(shown === "peek" ? "half" : shown === "half" ? "full" : "half");
    };

    root.addEventListener("touchstart", handleTouchStart, { passive: true });
    root.addEventListener("touchmove", handleTouchMove, { passive: false });
    root.addEventListener("touchend", handleTouchEnd);
    root.addEventListener("touchcancel", handleTouchEnd);
    root.addEventListener("pointerdown", handlePointerDown);
    root.addEventListener("dragstart", handleDragStart);
    root.addEventListener("click", handleClickCapture, true);
    root.addEventListener("click", handleClick);
    root.addEventListener("wheel", handleWheel, { passive: false });
    root.addEventListener("focusin", handleFocusIn);
    return () => {
      root.removeEventListener("touchstart", handleTouchStart);
      root.removeEventListener("touchmove", handleTouchMove);
      root.removeEventListener("touchend", handleTouchEnd);
      root.removeEventListener("touchcancel", handleTouchEnd);
      root.removeEventListener("pointerdown", handlePointerDown);
      root.removeEventListener("dragstart", handleDragStart);
      root.removeEventListener("click", handleClickCapture, true);
      root.removeEventListener("click", handleClick);
      root.removeEventListener("wheel", handleWheel);
      root.removeEventListener("focusin", handleFocusIn);
      handleMouseUp();
      collapsers.delete(collapse);
      window.clearTimeout(syncTimer);
      stepRef.current = null;
    };
  }, []);

  const nextSnapFromHandle: SheetSnap =
    snap === "peek" ? "half" : snap === "half" ? "full" : "half";

  return (
    <div
      ref={rootRef}
      role="region"
      aria-label={label}
      aria-hidden={hidden || undefined}
      inert={hidden}
      data-bottom-sheet="true"
      data-sheet-snap={snap}
      data-sheet-scrolls={scrollsContent}
      className={cn(
        "bottom-sheet fixed inset-x-0 bottom-0 z-[300] flex flex-col rounded-t-2xl border-t border-gray-200 bg-white shadow-[0_-6px_24px_rgba(15,23,42,0.16)] will-change-transform",
        hidden && "pointer-events-none invisible",
        className,
      )}
      style={{
        top,
        // 高さが分かるまでは画面の下に置き、分かったら下から出す
        transform: metrics
          ? toTransform(offsetOf(metrics, snap))
          : "translate3d(0, 100%, 0)",
        transition: SETTLE_TRANSITION,
      }}
    >
      {above && (
        <div
          data-sheet-above="true"
          data-sheet-no-drag="true"
          className="pointer-events-none absolute inset-x-0 bottom-full"
        >
          {above}
        </div>
      )}
      <div
        className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-t-2xl"
        // 中段で中身を送る画面は、見えている高さに収めて最後の行まで送れるようにする
        style={
          scrollAtHalf && snap === "half" && metrics
            ? { maxHeight: metrics.half }
            : undefined
        }
      >
        <button
          type="button"
          data-sheet-handle="true"
          aria-label={
            nextSnapFromHandle === "full"
              ? `${label}を広げる`
              : snap === "full"
                ? `${label}を半分に戻す`
                : `${label}を開く`
          }
          className="flex h-4 w-full shrink-0 cursor-grab touch-none items-center justify-center focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-600"
          onClick={() => stepRef.current?.()}
        >
          <span
            aria-hidden="true"
            className="h-1 w-9 rounded-full bg-gray-300"
          />
        </button>
        <div className="flex min-h-0 flex-1 flex-col">{children}</div>
      </div>
      <div
        ref={safeAreaRef}
        aria-hidden="true"
        className="pointer-events-none absolute bottom-0 left-0 h-[env(safe-area-inset-bottom,0px)] w-0"
      />
    </div>
  );
};
