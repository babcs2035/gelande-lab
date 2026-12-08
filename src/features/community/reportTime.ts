const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"];

/** 日本時間の日付 (YYYY-MM-DD) と時刻 (H:MM) */
function japanParts(date: Date) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Tokyo",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(date)
      .map(part => [part.type, part.value]),
  );
  return {
    day: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${Number(parts.hour)}:${parts.minute}`,
  };
}

const dayNumber = (day: string) => Date.parse(`${day}T00:00:00Z`) / 86_400_000;

/** 「今日」「昨日」、それより前は「12/6(土)」。年が違えば年も付ける。 */
function dayLabel(day: string, today: string) {
  const diff = dayNumber(today) - dayNumber(day);
  if (diff === 0) return "今日";
  if (diff === 1) return "昨日";
  const [year, month, date] = day.split("-").map(Number);
  const weekday =
    WEEKDAYS[new Date(Date.UTC(year, month - 1, date)).getUTCDay()];
  return `${year === Number(today.slice(0, 4)) ? "" : `${year}/`}${month}/${date}(${weekday})`;
}

/**
 * 投稿の時刻の書き方。「12/6(日) 11:40 滑走 / 11:44 投稿」の2つを必ず出す。
 * 滑走した時刻 (雪の様子がいつのものか) を先に置き、投稿した時刻は、
 * 滑走と同じ日なら時刻だけ、別の日なら日付も付ける。
 */
export function reportTimeText(
  observedOn: string,
  observedTime: string,
  createdAt: string,
  now = new Date(),
) {
  const today = japanParts(now).day;
  const observedClock = observedTime.replace(/^0(\d)/, "$1");
  const observed = `${dayLabel(observedOn, today)} ${observedClock}`;
  const created = new Date(createdAt);
  if (Number.isNaN(created.getTime())) return { observed, posted: null };
  const posted = japanParts(created);
  return {
    observed,
    posted:
      posted.day === observedOn
        ? posted.time
        : `${dayLabel(posted.day, today)} ${posted.time}`,
  };
}
