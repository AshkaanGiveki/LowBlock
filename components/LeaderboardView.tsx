"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { motion } from "motion/react";
import { BarChart3, Crown, Medal, Sparkles, Trophy, Users } from "lucide-react";
import { useLanguage } from "@/components/LanguageProvider";
import { formatNumber } from "@/lib/text";
import { Brand } from "@/components/Brand";
import { UserAvatar } from "@/components/UserAvatar";

type Row = {
  userId: string;
  points: number;
  predictions: number;
  submittedPredictions?: number;
  exact: number;
  username: string;
  avatarUrl: string | null;
  isDefendingChampion?: boolean;
};
type Props = {
  rows: Row[];
  me: string | null;
  usersCount?: number;
  picksCount?: number;
  roundsCount?: number;
};

export function LeaderboardView({
  rows,
  me,
  usersCount = rows.length,
  picksCount = rows.reduce((sum, row) => sum + row.predictions, 0),
  roundsCount = 0,
}: Props) {
  const { language, t } = useLanguage();
  const [visibleCount, setVisibleCount] = useState(10);
  const visibleRows = useMemo(
    () => rows.slice(0, visibleCount),
    [rows, visibleCount],
  );
  const podium = rows.slice(0, 3);
  const number = (value: number) =>
    formatNumber(value, language, { maximumFractionDigits: 1 });
  return (
    <main className="leaderboard-arena min-h-screen px-4 pb-28 pt-24 md:px-8 md:pt-32">
      <div className="mx-auto max-w-6xl">
        <section className="leaderboard-arena-hero relative overflow-hidden rounded-[2rem] border border-white/[.08] bg-[radial-gradient(circle_at_15%_15%,rgba(32,184,121,.24),transparent_35%),linear-gradient(145deg,#13231b,#090d0b)] p-6 md:p-10">
          <div className="relative">
            <div className="inline-flex items-center gap-2 rounded-full border border-brand/30 bg-brand/10 px-3 py-1.5 text-xs font-black text-brand">
              <Crown size={14} />
              {t("جدول امتیازات", "LEADERBOARD")}
            </div>
            <h1 className="mt-4 max-w-2xl text-3xl font-black md:text-5xl">
              {t(
                "رقابت واقعی، رتبه‌بندی شفاف",
                "A real competition, ranked transparently",
              )}
            </h1>
            <p className="mt-3 max-w-xl text-sm leading-7 text-[var(--muted)]">
              {t(
                "عملکرد بازیکنان LowBlock را از اولین پیش‌بینی تا امروز دنبال کنید.",
                "Follow every LowBlock player from their first pick to today.",
              )}
            </p>
            <div className="mt-7 grid max-w-3xl grid-cols-3 gap-3">
              <Metric
                icon={<Users size={16} />}
                value={usersCount}
                label={t("کاربر ثبت‌نام‌شده", "Registered users")}
                language={language}
              />
              <Metric
                icon={<Sparkles size={16} />}
                value={picksCount}
                label={t("پیش‌بینی امتیازدهی‌شده", "Scored picks")}
                language={language}
              />
              <Metric
                icon={<Trophy size={16} />}
                value={roundsCount}
                label={t("دور برگزارشده", "Rounds played")}
                language={language}
              />
            </div>
          </div>
          <Brand
            variant="stacked"
            className="pointer-events-none absolute bottom-8 right-10 hidden opacity-60 md:flex"
          />
        </section>
        {rows.length ? (
          <>
            <Podium rows={podium} language={language} t={t} />
            <section className="mt-7 overflow-hidden rounded-[1.75rem] border border-white/[.08] bg-[#101512] shadow-[0_20px_70px_rgba(0,0,0,.18)]">
              <div className="grid grid-cols-[42px_1fr_86px] items-center gap-3 border-b border-white/[.07] px-4 py-4 text-[10px] font-black tracking-wide text-[var(--muted)] md:grid-cols-[60px_1fr_150px_100px]">
                <span>#</span>
                <span>{t("بازیکن", "PLAYER")}</span>
                <span className="hidden md:block">
                  {t("عملکرد", "PERFORMANCE")}
                </span>
                <span className="text-left">{t("امتیاز", "POINTS")}</span>
              </div>
              {visibleRows.map((row, index) => {
                const accuracy = row.predictions
                  ? Math.round((row.exact / row.predictions) * 100)
                  : 0;
                return (
                  <motion.div
                    key={row.userId}
                    initial={{ opacity: 0, y: 14 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{
                      delay: Math.min(index, 9) * 0.045,
                      type: "spring",
                      stiffness: 360,
                      damping: 28,
                    }}
                    className={`grid grid-cols-[42px_1fr_86px] items-center gap-3 border-b border-white/[.05] px-4 py-4 last:border-0 md:grid-cols-[60px_1fr_150px_100px] ${row.userId === me ? "bg-brand/10" : ""}`}
                  >
                    <b
                      className={
                        index < 3 ? "text-[#e8c66a]" : "text-[var(--muted)]"
                      }
                    >
                      {number(index + 1)}
                    </b>
                    <Link
                      href={`/u/${encodeURIComponent(row.username)}`}
                      className="flex min-w-0 items-center gap-3"
                    >
                      <Avatar row={row} />
                      <div className="min-w-0">
                        <h3 className="truncate text-sm font-black">
                          {row.username}
                        </h3>
                        <p className="text-[10px] text-[var(--muted)]">
                          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                            <span className="rounded-md bg-white/[.07] px-1.5 py-0.5" title={t("کل پیش‌بینی‌های ثبت‌شده", "All submitted predictions")}>{number(row.submittedPredictions ?? row.predictions)} {t("کل", "all")}</span>
                            <span className="rounded-md bg-brand/10 px-1.5 py-0.5 text-brand" title={t("پیش‌بینی‌های امتیازدهی‌شده", "Scored predictions")}>{number(row.predictions)} {t("معتبر", "scored")}</span>
                            <span>{number(row.exact)} {t("دقیق", "exact")}</span>
                          </span>
                        </p>
                      </div>
                    </Link>
                    <div className="hidden md:block">
                      <div className="mb-1 flex justify-between text-[10px] text-[var(--muted)]">
                        <span>{number(accuracy)}%</span>
                        <span>{t("دقت", "accuracy")}</span>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
                        <div
                          className="h-full rounded-full bg-brand"
                          style={{ width: `${accuracy}%` }}
                        />
                      </div>
                    </div>
                    <b className="text-left text-lg text-brand">
                      {number(row.points)}
                    </b>
                  </motion.div>
                );
              })}
              {visibleCount < rows.length && (
                <div className="flex justify-center border-t border-white/[.06] p-4">
                  <button
                    type="button"
                    onClick={() =>
                      setVisibleCount((count) =>
                        Math.min(count + 10, rows.length),
                      )
                    }
                    className="inline-flex items-center gap-2 rounded-xl border border-brand/30 bg-brand/10 px-5 py-3 text-sm font-black text-brand transition hover:bg-brand/20"
                  >
                    <BarChart3 size={16} />
                    {t("نمایش ۱۰ بازیکن بعدی", "Load 10 more players")}
                  </button>
                </div>
              )}
            </section>
          </>
        ) : (
          <div className="mt-8 rounded-2xl border border-dashed border-white/10 p-14 text-center">
            <Trophy className="mx-auto mb-4 text-brand" size={36} />
            <h2 className="font-black">
              {t("هنوز بازیکنی ثبت نشده است", "No players yet")}
            </h2>
          </div>
        )}
      </div>
    </main>
  );
}

function Podium({
  rows,
  language,
  t,
}: {
  rows: Row[];
  language: "fa" | "en";
  t: (fa: string, en: string) => string;
}) {
  return (
    <section className="relative mt-8 overflow-hidden rounded-[2.25rem] border border-brand/20 bg-[radial-gradient(circle_at_50%_-15%,rgba(32,184,121,.3),transparent_45%),linear-gradient(160deg,#14251d,#080d0a)] px-3 pb-4 pt-5 shadow-[0_25px_90px_rgba(0,0,0,.3)] sm:px-6">
      <div className="pointer-events-none absolute left-1/2 top-0 h-40 w-72 -translate-x-1/2 rounded-full bg-brand/10 blur-3xl" />
      <div className="relative mb-5 flex items-center justify-between px-2">
        <div>
          <p className="text-[10px] font-black tracking-[.2em] text-brand">
            {t("سه رتبه اول", "TOP THREE")}
          </p>
          <h2 className="mt-1 text-xl font-black text-white sm:text-2xl">
            {t("قله جدول", "The summit")}
          </h2>
        </div>
        <Trophy size={24} className="text-[#e8c66a]" />
      </div>
      <div className="relative grid grid-cols-2 items-end gap-3 md:grid-cols-3 md:gap-5">
        <div className="order-2 md:order-1">
          {rows[1] && (
            <PodiumCard row={rows[1]} rank={2} language={language} t={t} />
          )}
        </div>
        <div className="order-1 col-span-2 md:order-2 md:col-span-1">
          {rows[0] && (
            <PodiumCard row={rows[0]} rank={1} language={language} t={t} />
          )}
        </div>
        <div className="order-3">
          {rows[2] && (
            <PodiumCard row={rows[2]} rank={3} language={language} t={t} />
          )}
        </div>
      </div>
    </section>
  );
}
function PodiumCard({
  row,
  rank,
  language,
  t,
}: {
  row: Row;
  rank: number;
  language: "fa" | "en";
  t: (fa: string, en: string) => string;
}) {
  const first = rank === 1;
  const accent = first ? "#e8c66a" : rank === 2 ? "#d5e3e0" : "#c8895b";
  return (
    <Link
      href={`/u/${encodeURIComponent(row.username)}`}
      className={`group relative block overflow-hidden rounded-[1.6rem] border p-4 text-center transition duration-300 hover:-translate-y-2 ${first ? "border-[#e8c66a]/60 bg-[linear-gradient(160deg,rgba(232,198,106,.22),rgba(232,198,106,.04))] shadow-[0_18px_55px_rgba(232,198,106,.14)] md:-translate-y-3" : "border-white/10 bg-white/[.045]"}`}
    >
      <div
        className="absolute inset-x-0 top-0 h-1"
        style={{ backgroundColor: accent }}
      />
      <div className="relative mx-auto mb-3 grid w-fit place-items-center">
        <span
          className="absolute -inset-2 rounded-full border border-dashed opacity-40 transition duration-500 group-hover:rotate-180"
          style={{ borderColor: accent }}
        />
        <Avatar row={row} large />
        <span
          className="absolute -bottom-2 grid h-7 w-7 place-items-center rounded-full border-2 border-[#101812] text-[10px] font-black text-[#101812]"
          style={{ backgroundColor: accent }}
        >
          {rank}
        </span>
      </div>
      <p className="truncate text-sm font-black text-white">{row.username}</p>
      <p className="mt-1 text-[10px] text-white/50">
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <span className="rounded-md bg-white/10 px-1.5 py-0.5" title={t("کل پیش‌بینی‌های ثبت‌شده", "All submitted predictions")}>{number(row.submittedPredictions ?? row.predictions, language)} {t("کل", "all")}</span>
          <span className="rounded-md bg-brand/15 px-1.5 py-0.5 text-brand" title={t("پیش‌بینی‌های امتیازدهی‌شده", "Scored predictions")}>{number(row.predictions, language)} {t("معتبر", "scored")}</span>
          <span>{number(row.exact, language)} {t("دقیق", "exact")}</span>
        </span>
      </p>
      <div className="mt-4 flex items-center justify-center gap-1.5 text-xl font-black text-brand">
        <Sparkles size={15} />
        {number(row.points, language)}
        <span className="text-[9px] font-bold text-white/40">PTS</span>
      </div>
    </Link>
  );
}
function number(value: number, language: "fa" | "en") {
  return formatNumber(value, language);
}
function Metric({
  icon,
  value,
  label,
  language,
}: {
  icon: React.ReactNode;
  value: number;
  label: string;
  language: "fa" | "en";
}) {
  return (
    <div className="rounded-2xl border border-white/[.08] bg-black/20 p-3">
      <span className="text-brand">{icon}</span>
      <AnimatedNumber value={value} language={language} />
      <small className="block text-[10px] text-[var(--muted)]">{label}</small>
    </div>
  );
}
function AnimatedNumber({
  value,
  language,
}: {
  value: number;
  language: "fa" | "en";
}) {
  const [current, setCurrent] = useState(0);
  useEffect(() => {
    const started = performance.now();
    const duration = 850;
    let frame = 0;
    const tick = (now: number) => {
      const progress = Math.min((now - started) / duration, 1);
      setCurrent(Math.round(value * (1 - Math.pow(1 - progress, 3))));
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return (
    <b className="mt-1 block text-2xl tracking-tight">
      {formatNumber(current, language)}
    </b>
  );
}
function Avatar({ row, large = false }: { row: Row; large?: boolean }) {
  return (
    <UserAvatar
      name={row.username}
      avatarUrl={row.avatarUrl}
      isDefendingChampion={row.isDefendingChampion}
      className={`${large ? "h-16 w-16 border-2 border-white/30 text-lg" : "h-9 w-9 border-2 border-white/10 text-[10px]"}`}
    />
  );
}
