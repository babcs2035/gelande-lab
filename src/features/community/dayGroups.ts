// 投稿を「同じ人・同じ滑走日・同じスキー場」のまとまりに分ける。保存は写真1枚＝1件の
// ままで、一覧ではまとまり1つを1枚のカードとして見せる。
import { ENTRY_KINDS, type PublicPost } from "./contract";

export type DayGroup = {
  key: string;
  /** まとまりの中の投稿。滑走した時刻の順 */
  posts: PublicPost[];
};

/** まとまりのカードに並べる写真の数（3列×3段） */
export const DAY_CARD_TILES = 9;

/** まとまりの鍵。同じ人・同じ滑走日・同じスキー場の投稿で同じになる */
export const dayGroupKey = (post: PublicPost) =>
  `${post.author.id}\u0000${post.observedOn}\u0000${post.resortId}`;

/**
 * 並び順を保ったまま、まとまりに分ける。まとまりの位置は、その最初の投稿が
 * 出てきた位置。まとまりの中は滑走した時刻の順に並べ直す。
 */
export function groupPostsByDay(posts: readonly PublicPost[]): DayGroup[] {
  const groups = new Map<string, PublicPost[]>();
  for (const post of posts) {
    const key = dayGroupKey(post);
    const group = groups.get(key);
    if (group) {
      if (!group.some(item => item.id === post.id)) group.push(post);
    } else groups.set(key, [post]);
  }
  return [...groups].map(([key, items]) => ({
    key,
    posts: items
      .map((post, index) => ({ post, index }))
      .sort(
        (a, b) =>
          a.post.observedTime.localeCompare(b.post.observedTime) ||
          a.post.createdAt.localeCompare(b.post.createdAt) ||
          a.index - b.index,
      )
      .map(({ post }) => post),
  }));
}

/** 見出しの「コース 5・コブ 2・リフト 1」。種類ごとの件数 */
export function dayKindCounts(posts: readonly PublicPost[]) {
  return (Object.keys(ENTRY_KINDS) as (keyof typeof ENTRY_KINDS)[]).flatMap(
    kind => {
      const count = posts.filter(post => post.entries[0]?.kind === kind).length;
      return count ? [{ kind, label: ENTRY_KINDS[kind], count }] : [];
    },
  );
}

/**
 * カードに並べる写真。9件までは全部、10件以上は8件と、残りの数を重ねる9件目。
 * `more` は9件目に重ねる「+N」(9件目自身を含む残りの件数)。
 */
export function dayCardTiles(posts: readonly PublicPost[]) {
  if (posts.length <= DAY_CARD_TILES) return { tiles: [...posts], more: 0 };
  return {
    tiles: posts.slice(0, DAY_CARD_TILES),
    more: posts.length - (DAY_CARD_TILES - 1),
  };
}
