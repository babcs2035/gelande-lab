"use client";

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";
import { markLiveCameraFailed } from "./failedCameras";
import { LiveCameraPlayer } from "./LiveCameraPlayer";
import type { ResortLiveCameraView } from "./model";

/**
 * ライブカメラのプレーヤーを、画面をまたいで使い回す。
 *
 * カメラのタブで映っているプレーヤーを、そのまま地図と一緒に見る画面（LiveCameraDetail）へ
 * 持っていき、YouTube・配信プレーヤー・静止画を読み直さない。
 * プレーヤーは1台ずつ自分の箱（container）に描き、その箱を表示する場所（LiveCameraSlot）へ
 * 動かす。動かすときは `moveBefore`（iframe の中身を保ったまま要素を移せる）を使う。
 * 使えないブラウザでは普通に移すので、iframe は読み直しになる（静止画は読み直さない）。
 * どの場所にも出ていない箱は画面の外に置いておき、しばらく使われなければ捨てる。
 */

/** どこにも出ていないプレーヤーを持っておく時間 */
const KEEP_PARKED_MS = 60_000;

type Entry = {
  camera: ResortLiveCameraView;
  container: HTMLDivElement;
  owner: symbol | null;
  parkedAt: number | null;
};

const entries = new Map<string, Entry>();
const listeners = new Set<() => void>();
let snapshot: Entry[] = [];
let parking: HTMLDivElement | null = null;
let pruneTimer = 0;

const notify = () => {
  snapshot = [...entries.values()];
  for (const listener of listeners) listener();
};

/** どこにも出ていない箱の置き場所。画面の外に置き、押せない・読み上げない */
const parkingLot = () => {
  if (parking?.isConnected) return parking;
  parking = document.createElement("div");
  parking.setAttribute("aria-hidden", "true");
  parking.inert = true;
  Object.assign(parking.style, {
    position: "fixed",
    left: "-10000px",
    top: "0",
    width: "320px",
    pointerEvents: "none",
  });
  document.body.append(parking);
  return parking;
};

type MovableParent = HTMLElement & {
  moveBefore?: (node: Node, child: Node | null) => void;
};

/** 中身を保ったまま箱を移す。できないときは普通に移す */
const moveInto = (parent: MovableParent, node: HTMLElement) => {
  if (node.parentNode === parent) return;
  if (node.isConnected && parent.isConnected && parent.moveBefore) {
    try {
      parent.moveBefore(node, null);
      return;
    } catch {
      // 別の文書などで移せないときは下で普通に移す
    }
  }
  parent.append(node);
};

const prune = () => {
  window.clearTimeout(pruneTimer);
  const now = Date.now();
  let changed = false;
  let next = Number.POSITIVE_INFINITY;
  for (const [id, entry] of entries) {
    if (entry.parkedAt === null) continue;
    const left = entry.parkedAt + KEEP_PARKED_MS - now;
    if (left > 0) {
      next = Math.min(next, left);
      continue;
    }
    entry.container.remove();
    entries.delete(id);
    changed = true;
  }
  if (changed) notify();
  if (Number.isFinite(next)) pruneTimer = window.setTimeout(prune, next + 50);
};

const attach = (
  camera: ResortLiveCameraView,
  slot: HTMLElement,
  owner: symbol,
) => {
  let entry = entries.get(camera.id);
  if (!entry) {
    const container = document.createElement("div");
    container.className = "w-full";
    entry = { camera, container, owner, parkedAt: null };
    entries.set(camera.id, entry);
  }
  entry.camera = camera;
  entry.owner = owner;
  entry.parkedAt = null;
  moveInto(slot, entry.container);
  notify();
};

const detach = (cameraId: string, owner: symbol) => {
  const entry = entries.get(cameraId);
  // 別の場所がもう引き取っていたら、そのままにする
  if (!entry || entry.owner !== owner) return;
  entry.owner = null;
  entry.parkedAt = Date.now();
  moveInto(parkingLot(), entry.container);
  notify();
  window.clearTimeout(pruneTimer);
  pruneTimer = window.setTimeout(prune, KEEP_PARKED_MS + 50);
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const NO_ENTRIES: Entry[] = [];

/**
 * プレーヤーを描く本体。画面を切り替えても消えない場所（HomeLayout）に1つだけ置く。
 */
export function LiveCameraPlayerPool() {
  const list = useSyncExternalStore(
    subscribe,
    () => snapshot,
    () => NO_ENTRIES,
  );
  return (
    <>
      {list.map(entry =>
        entry.camera.embed
          ? createPortal(
              <LiveCameraPlayer
                camera={entry.camera}
                className="rounded-md"
                onFailed={() => markLiveCameraFailed(entry.camera.id)}
              />,
              entry.container,
              entry.camera.id,
            )
          : null,
      )}
    </>
  );
}

/**
 * プレーヤーを出す場所。同じカメラが前の画面で映っていれば、それをそのまま持ってくる。
 * 高さはプレーヤーが決める（届くまでの一瞬だけ、映像と同じ 16:9 の枠を取る）。
 */
export function LiveCameraSlot({
  camera,
  className,
}: {
  camera: ResortLiveCameraView;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const cameraRef = useRef(camera);
  cameraRef.current = camera;
  const [filled, setFilled] = useState(() => entries.has(camera.id));
  // 画面から外れる前（DOM から外される前）に置き場所へ移すので、layout effect で行う
  useLayoutEffect(() => {
    const slot = ref.current;
    if (!slot) return;
    const owner = Symbol(camera.id);
    attach(cameraRef.current, slot, owner);
    return () => detach(camera.id, owner);
  }, [camera.id]);
  useEffect(() => {
    const slot = ref.current;
    if (!slot) return;
    const update = () => setFilled(slot.scrollHeight > 0);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(slot);
    return () => observer.disconnect();
  }, []);
  return (
    <div
      ref={ref}
      className={cn("w-full", !filled && "aspect-video", className)}
    />
  );
}
