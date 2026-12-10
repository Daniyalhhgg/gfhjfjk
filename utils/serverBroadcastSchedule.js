const { getTimezone } = require("../services/hotelConfig");
const REPEATS = new Set(["once", "hourly", "daily", "weekly", "monthly"]);

function zonedParts(date) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: getTimezone(),
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    weekday: "short",
    hourCycle: "h23",
  }).formatToParts(date);
  const value = (type) => parts.find((part) => part.type === type)?.value;
  return {
    year: Number(value("year")),
    month: Number(value("month")),
    day: Number(value("day")),
    hour: Number(value("hour")),
    minute: Number(value("minute")),
    second: Number(value("second")),
    weekday: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(value("weekday")),
  };
}

function zonedDate(parts) {
  const localAsUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second || 0);
  const observed = zonedParts(new Date(localAsUtc));
  const observedAsUtc = Date.UTC(observed.year, observed.month - 1, observed.day, observed.hour, observed.minute, observed.second);
  return new Date(localAsUtc - (observedAsUtc - localAsUtc));
}

function nextCalendarDate(parts, days = 1) {
  const date = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + days));
  return { ...parts, year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() };
}

function computeNextBroadcastRun(schedule, from = new Date()) {
  const now = new Date(from);
  if (Number.isNaN(now.getTime())) throw new Error("Current time is invalid.");
  if (schedule.repeat === "once") {
    const at = new Date(schedule.at);
    return Number.isNaN(at.getTime()) ? null : at;
  }

  const parts = zonedParts(now);
  let target = { ...parts, second: 0 };
  if (schedule.repeat === "hourly") {
    target.minute = Number(schedule.minute);
    if (parts.minute > target.minute || (parts.minute === target.minute && parts.second > 0)) {
      target.hour = (parts.hour + 1) % 24;
      if (target.hour === 0) {
        target = nextCalendarDate(parts, 1);
        target.hour = 0;
      }
      target.minute = Number(schedule.minute);
      target.second = 0;
    }
  } else {
    const [hour, minute] = String(schedule.time || "").split(":").map(Number);
    target.hour = hour;
    target.minute = minute;
    if (schedule.repeat === "weekly") {
      const daysUntil = (Number(schedule.weekday) - parts.weekday + 7) % 7;
      target = nextCalendarDate(target, daysUntil);
    } else if (schedule.repeat === "monthly") {
      target.day = Number(schedule.monthDay);
      if (target.day < parts.day || (target.day === parts.day &&
        (target.hour < parts.hour || (target.hour === parts.hour && target.minute <= parts.minute)))) {
        target.month++;
        if (target.month > 12) { target.month = 1; target.year++; }
      }
    }
    if (schedule.repeat === "daily" || schedule.repeat === "weekly") {
      const candidate = zonedDate(target);
      if (candidate.getTime() <= now.getTime()) target = nextCalendarDate(target, schedule.repeat === "weekly" ? 7 : 1);
    }
  }

  const next = zonedDate(target);
  if (next.getTime() <= now.getTime()) return computeNextBroadcastRun(schedule, new Date(now.getTime() + 60_000));
  return next;
}

function validateBroadcastSchedule(input, now = new Date()) {
  if (!input || !REPEATS.has(input.repeat)) throw new Error("Choose a valid broadcast repeat schedule.");
  const schedule = {
    repeat: input.repeat,
    time: String(input.time || ""),
    weekday: input.weekday === undefined || input.weekday === null || input.weekday === "" ? null : Number(input.weekday),
    monthDay: input.monthDay === undefined || input.monthDay === null || input.monthDay === "" ? null : Number(input.monthDay),
    minute: input.minute === undefined || input.minute === null || input.minute === "" ? null : Number(input.minute),
    at: null,
  };

  if (input.repeat === "once") {
    const at = new Date(input.at);
    if (Number.isNaN(at.getTime()) || at <= now) throw new Error("Choose a one-time date and time in the future.");
    schedule.at = at;
  } else if (input.repeat === "hourly") {
    if (![0, 15, 30, 45].includes(schedule.minute)) throw new Error("Hourly broadcasts must run at minute 00, 15, 30, or 45.");
  } else {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(schedule.time)) throw new Error("Choose a valid Pakistan-time schedule time.");
    if (input.repeat === "weekly" && (!Number.isInteger(schedule.weekday) || schedule.weekday < 0 || schedule.weekday > 6)) {
      throw new Error("Choose a valid weekday.");
    }
    if (input.repeat === "monthly" && (!Number.isInteger(schedule.monthDay) || schedule.monthDay < 1 || schedule.monthDay > 28)) {
      throw new Error("Choose a monthly date from 1 through 28.");
    }
  }

  schedule.nextRunAt = computeNextBroadcastRun(schedule, now);
  if (!schedule.nextRunAt) throw new Error("Could not calculate the next broadcast time.");
  return schedule;
}

module.exports = { computeNextBroadcastRun, validateBroadcastSchedule };
