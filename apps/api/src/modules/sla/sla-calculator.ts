import { DEFAULT_SLA_MINUTES, type TicketPriority } from "@campusfix/shared";

export interface SlaDeadlineConfig {
  acknowledgementMinutes: number;
  resolutionMinutes: number;
  workingHoursOnly: boolean;
  workdayStartHour: number;
  workdayEndHour: number;
}

/**
 * Adds minutes respecting optional working hours (Mon-Sat, configurable hours).
 */
export function addMinutesWithWorkingHours(
  start: Date,
  minutes: number,
  config: Pick<SlaDeadlineConfig, "workingHoursOnly" | "workdayStartHour" | "workdayEndHour">
): Date {
  if (!config.workingHoursOnly) {
    return new Date(start.getTime() + minutes * 60 * 1000);
  }

  let remaining = minutes;
  const cursor = new Date(start.getTime());
  const startHr = config.workdayStartHour;
  const endHr = Math.max(startHr + 1, config.workdayEndHour);

  let guard = 0;
  while (remaining > 0 && guard < 10000) {
    guard += 1;
    // Skip Sundays (0)
    if (cursor.getDay() === 0) {
      cursor.setDate(cursor.getDate() + 1);
      cursor.setHours(startHr, 0, 0, 0);
      continue;
    }

    const hour = cursor.getHours() + cursor.getMinutes() / 60;
    if (hour < startHr) {
      cursor.setHours(startHr, 0, 0, 0);
      continue;
    }
    if (hour >= endHr) {
      cursor.setDate(cursor.getDate() + 1);
      cursor.setHours(startHr, 0, 0, 0);
      continue;
    }

    const endOfWorkday = new Date(cursor.getTime());
    endOfWorkday.setHours(endHr, 0, 0, 0);
    const availMinutes = Math.floor((endOfWorkday.getTime() - cursor.getTime()) / 60000);

    if (remaining <= availMinutes) {
      return new Date(cursor.getTime() + remaining * 60 * 1000);
    }

    remaining -= availMinutes;
    cursor.setDate(cursor.getDate() + 1);
    cursor.setHours(startHr, 0, 0, 0);
  }

  return cursor;
}

export function calculateSlaDeadlines(
  createdAt: Date,
  priority: TicketPriority,
  policy?: Partial<SlaDeadlineConfig> | null
): { acknowledgementDue: Date; resolutionDueAt: Date } {
  const defaults = DEFAULT_SLA_MINUTES[priority];
  const cfg: SlaDeadlineConfig = {
    acknowledgementMinutes: policy?.acknowledgementMinutes ?? defaults.acknowledgementMinutes,
    resolutionMinutes: policy?.resolutionMinutes ?? defaults.resolutionMinutes,
    workingHoursOnly: policy?.workingHoursOnly ?? false,
    workdayStartHour: policy?.workdayStartHour ?? 8,
    workdayEndHour: policy?.workdayEndHour ?? 20,
  };

  return {
    acknowledgementDue: addMinutesWithWorkingHours(createdAt, cfg.acknowledgementMinutes, cfg),
    resolutionDueAt: addMinutesWithWorkingHours(createdAt, cfg.resolutionMinutes, cfg),
  };
}
